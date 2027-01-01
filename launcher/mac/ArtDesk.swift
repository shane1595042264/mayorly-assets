import AppKit
import WebKit

private let environment = ProcessInfo.processInfo.environment
private let unseen = environment["ART_DESK_UNSEEN"] == "1"
private let shot = environment["ART_DESK_SHOT"]
private let port = UInt16(environment["DESK_PORT"] ?? "") ?? 4780
private let origin = "http://127.0.0.1:\(port)"
private var files: FileManager { FileManager.default }

private func setting(_ key: String) -> String? {
    Bundle.main.object(forInfoDictionaryKey: key) as? String
}

private func paths(_ key: String) -> [String] {
    let entries = Bundle.main.object(forInfoDictionaryKey: key) as? [String] ?? []
    return entries.map { ($0 as NSString).expandingTildeInPath }
}

private func remembered(_ key: String) -> String? {
    unseen ? nil : UserDefaults.standard.string(forKey: key)
}

private func repository() -> String? {
    var folders = [setting("ArtDeskRepository"), remembered("Folder")].compactMap { $0 }
    folders += paths("ArtDeskFolders")
    if let repo = folders.first(where: isRepository) { return repo }
    let neighbors = [environment["MAYORLY_APP"]].compactMap { $0 } + paths("ArtDeskNeighbors")
    for mayorly in neighbors where files.fileExists(atPath: mayorly) {
        let parent = URL(fileURLWithPath: mayorly).deletingLastPathComponent()
        let sibling = parent.appendingPathComponent("mayorly-assets").path
        if isRepository(sibling) { return sibling }
    }
    return nil
}

private func isRepository(_ path: String) -> Bool {
    ["classes.json", "scripts/desk.mjs", "desk/index.html"].allSatisfy { files.isReadableFile(atPath: path + "/" + $0) }
}

private func isNode(_ path: String) -> Bool {
    var directory: ObjCBool = false
    return files.fileExists(atPath: path, isDirectory: &directory) && !directory.boolValue && files.isExecutableFile(atPath: path)
}

private func nodePath() -> String? {
    let preferred = [setting("ArtDeskNode"), remembered("Node")].compactMap { $0 }
    if let node = (preferred + paths("ArtDeskBins").map { $0 + "/node" }).first(where: isNode) { return node }
    for folder in paths("ArtDeskVersions") {
        let versions = (try? files.contentsOfDirectory(atPath: folder)) ?? []
        let newest = versions.filter { $0.drop(while: { $0 == "v" }).first?.isNumber == true }
            .sorted { $0.compare($1, options: .numeric) == .orderedDescending }
        if let node = newest.map({ folder + "/" + $0 + "/bin/node" }).first(where: isNode) { return node }
    }
    return nil
}

// A server on this port gets one local request. Never follow it elsewhere or ask for credentials.
private final class LocalOnly: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        completionHandler(.cancelAuthenticationChallenge, nil)
    }
}

private enum Answer { case desk, offline, occupied }

@MainActor
private final class Desk: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate {
    let background = NSColor(srgbRed: 11/255, green: 12/255, blue: 14/255, alpha: 1)
    var window: NSWindow?
    var page: WKWebView?
    var folder: String?
    var child: Process?
    var connection: Task<Void, Never>?
    var capture: Task<Void, Never>?
    var lastCrash: Date?
    var quitting = false
    var finishedLaunching = false
    var began = false
    var beganHidden = false
    var hidden = true
    var failed = false
    var launchVerb: String?
    var previousApp = NSWorkspace.shared.frontmostApplication
    var givesBackUntil = Date.distantPast
    var signals: [DispatchSourceSignal] = []
    let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 3
        config.timeoutIntervalForResource = 4
        config.urlCredentialStorage = nil
        config.httpCookieStorage = nil
        config.urlCache = nil
        return URLSession(configuration: config, delegate: LocalOnly(), delegateQueue: nil)
    }()

    func applicationWillFinishLaunching(_ notification: Notification) {
        NSAppleEventManager.shared().setEventHandler(self, andSelector: #selector(getURL(_:reply:)),
            forEventClass: AEEventClass(kInternetEventClass), andEventID: AEEventID(kAEGetURL))
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(activated(_:)),
            name: NSWorkspace.didActivateApplicationNotification, object: nil)
        // This injection is only for the no-window test executable.
        if unseen, let link = environment["ART_DESK_LINK"], let url = URL(string: link) {
            receive([url])
        }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        for sig in [SIGTERM, SIGINT, SIGHUP] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            source.setEventHandler { [weak self] in self?.requestQuit() }
            source.resume()
            signals.append(source)
        }
        finishedLaunching = true
        // A link may arrive before or after this. A launch that is not a default one waits for it, so no
        // window flashes up. macOS also says "not default" when it restores windows after a restart, and
        // then no link comes: the wait ends by itself.
        if let launchVerb {
            begin(launchVerb)
        } else if unseen || (notification.userInfo?[NSApplication.launchIsDefaultUserInfoKey] as? Bool) != false {
            begin("open")
        } else {
            Task {
                try? await Task.sleep(for: .seconds(1))
                begin("open")
            }
        }
    }

    func begin(_ verb: String) {
        guard !began, !quitting else { return }
        began = true
        beganHidden = verb == "start"
        hidden = beganHidden
        if hidden { backgroundMode() } else { front() }
        connect()
    }

    @objc func activated(_ notification: Notification) {
        if let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
           app.processIdentifier != ProcessInfo.processInfo.processIdentifier {
            previousApp = app
        }
    }

    func returnKeyboard() {
        guard !unseen, NSApp.isActive, let previousApp, !previousApp.isTerminated,
              previousApp.processIdentifier != ProcessInfo.processInfo.processIdentifier else { return }
        NSApp.yieldActivation(to: previousApp)
        previousApp.activate(options: [])
    }

    // macOS brings an app to the front for its link, sometimes only after the link itself. Later than
    // that it is somebody opening Art Desk, who wants it in front.
    func applicationDidBecomeActive(_ notification: Notification) {
        if hidden && Date() < givesBackUntil { returnKeyboard() }
    }

    func backgroundMode() {
        hidden = true
        givesBackUntil = Date().addingTimeInterval(2)
        window?.orderOut(nil)
        if !unseen { NSApp.setActivationPolicy(.accessory) }
        returnKeyboard()
    }

    func front() {
        guard !quitting else { return }
        hidden = false
        guard !unseen else { return }
        NSApp.setActivationPolicy(.regular)
        if window == nil {
            menus()
            let frame = NSRect(x: 0, y: 0, width: 1360, height: 900)
            let win = NSWindow(contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable],
                               backing: .buffered, defer: false)
            win.title = "Art Desk"
            win.isReleasedWhenClosed = false
            win.isRestorable = false
            win.appearance = NSAppearance(named: .darkAqua)
            win.backgroundColor = background
            win.titlebarAppearsTransparent = true
            win.titlebarSeparatorStyle = .none
            win.minSize = NSSize(width: 900, height: 600)
            win.setFrame(frame, display: false)
            if !win.setFrameUsingName("Art Desk") { win.center() }
            win.setFrameAutosaveName("Art Desk")
            win.delegate = self
            window = win
        }
        window?.deminiaturize(nil)
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !began {
            launchVerb = "open"
            if finishedLaunching { begin("open") }
        } else {
            showDesk()
        }
        return false
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        receive(urls)
    }

    @objc func getURL(_ event: NSAppleEventDescriptor, reply: NSAppleEventDescriptor) {
        guard let text = event.paramDescriptor(forKeyword: AEKeyword(keyDirectObject))?.stringValue,
              let url = URL(string: text) else { return }
        receive([url])
    }

    func receive(_ urls: [URL]) {
        // The website can bring up this desk. No part of the link is a page, path or argument.
        let verb = urls.first(where: {
            $0.scheme?.lowercased() == "mayorly-art" && ["start", "open"].contains($0.host?.lowercased() ?? "")
        })?.host?.lowercased()
        if !began {
            let initialVerb = verb ?? "open"
            launchVerb = initialVerb
            if finishedLaunching { begin(initialVerb) }
        } else if verb == "open" || (verb == "start" && failed) {
            showDesk()
        } else if verb == "start" && hidden {
            backgroundMode()
        }
    }

    func showDesk() {
        let needsPage = hidden
        front()
        if failed { tryAgain() } else if needsPage { connect() }
    }

    func discardPage() {
        capture?.cancel()
        page?.navigationDelegate = nil
        page?.stopLoading()
        window?.contentView = nil
        page = nil
    }

    func message(_ heading: String, detail: String? = nil, retry: Bool = false) {
        guard let window else { return }
        let view = NSView(frame: window.contentView?.bounds ?? .zero)
        let title = NSTextField(labelWithString: heading)
        title.font = .systemFont(ofSize: 19, weight: .medium)
        let stack = NSStackView(views: [title])
        stack.orientation = .vertical
        stack.spacing = 18
        if let detail {
            let text = NSTextField(wrappingLabelWithString: detail)
            text.font = .monospacedSystemFont(ofSize: 12, weight: .regular)
            text.textColor = .secondaryLabelColor
            text.isSelectable = true
            text.maximumNumberOfLines = 14
            text.widthAnchor.constraint(equalToConstant: 720).isActive = true
            stack.addArrangedSubview(text)
        }
        if retry {
            let again = NSButton(title: "Try again", target: self, action: #selector(tryAgain))
            again.keyEquivalent = "\r"
            let log = NSButton(title: "Show the log", target: self, action: #selector(showLog))
            stack.addArrangedSubview(NSStackView(views: [again, log]))
        }
        view.addSubview(stack)
        stack.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
                                     stack.centerYAnchor.constraint(equalTo: view.centerYAnchor)])
        window.contentView = view
    }

    var logURL: URL? {
        folder.map { URL(fileURLWithPath: $0).appendingPathComponent(".desk/desk.log") }
    }

    func fail(_ reason: String, occupied: Bool = false) {
        guard !quitting else { return }
        failed = true
        connection?.cancel()
        discardPage()
        if unseen || shot != nil {
            report(["desk": occupied ? "conflict" : "error", "error": reason, "slots": 0, "title": ""])
            return
        }
        front()
        var tail: String?
        if !occupied, let url = logURL, let log = try? String(contentsOf: url, encoding: .utf8) {
            tail = log.split(whereSeparator: \.isNewline).suffix(10).joined(separator: "\n")
        }
        message(reason, detail: tail, retry: true)
    }

    @objc func tryAgain() {
        lastCrash = nil
        front()
        connect()
    }

    func choose(_ prompt: String, key: String, validate: (String) -> String?) -> String? {
        guard !unseen else { return nil }
        front()
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.message = prompt
        panel.prompt = "Choose"
        guard panel.runModal() == .OK, let path = panel.url?.path, let chosen = validate(path) else { return nil }
        UserDefaults.standard.set(chosen, forKey: key)
        return chosen
    }

    func start() -> Bool {
        if folder == nil {
            folder = choose("Choose the mayorly-assets folder.", key: "Folder") { isRepository($0) ? $0 : nil }
        }
        guard let folder else {
            fail("Choose the folder that holds the desk and the drawings.")
            return false
        }
        guard let node = nodePath() ?? choose("Choose the folder with Node.js in it.", key: "Node", validate: {
            [$0 + "/node", $0 + "/bin/node"].first(where: isNode)
        }) else {
            fail("Art Desk needs Node.js to start.")
            return false
        }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: node)
        process.currentDirectoryURL = URL(fileURLWithPath: folder)
        process.arguments = ["scripts/desk.mjs", "--no-open", "--quit-idle", "--log", ".desk/desk.log"]
            + (environment["ART_DESK_ARGS"] ?? "").split(whereSeparator: \.isWhitespace).map(String.init)
        var env = environment
        let bin = (node as NSString).deletingLastPathComponent
        env["PATH"] = ([bin] + paths("ArtDeskPath") + [env["PATH"] ?? ""]).filter { !$0.isEmpty }.joined(separator: ":")
        env["DESK_PORT"] = String(port)
        process.environment = env
        // A pipe would break if the app went away. The desk keeps its own log.
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { [weak self] ended in
            // AppKit waits for a termination reply in a modal run loop.
            RunLoop.main.perform(inModes: [.common, .modalPanel]) { [weak self] in
                MainActor.assumeIsolated { self?.stopped(ended) }
            }
        }
        do {
            try files.createDirectory(atPath: folder + "/.desk", withIntermediateDirectories: true)
            try process.run()
            child = process
            return true
        } catch {
            fail("The desk could not start. Check Node.js and the drawings folder.")
            return false
        }
    }

    func probe() async -> Answer {
        guard let url = URL(string: origin + "/api/state") else { return .occupied }
        do {
            let (data, response) = try await session.data(from: url)
            guard (response as? HTTPURLResponse)?.statusCode == 200,
                  let state = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  state["slots"] is [Any] else { return .occupied }
            return .desk
        } catch let error as URLError where error.code == .cannotConnectToHost {
            return .offline
        } catch {
            return .occupied
        }
    }

    func connect() {
        connection?.cancel()
        discardPage()
        failed = false
        message("Opening the desk")
        connection = Task {
            folder = repository()
            var deadline = Date().addingTimeInterval(20)
            while !Task.isCancelled {
                let answer = await probe()
                guard !Task.isCancelled else { return }
                switch answer {
                case .desk:
                    if hidden {
                        if child == nil {
                            requestQuit()
                        } else if unseen, let child {
                            // A readiness record lets tests stop exactly our child, without LaunchServices.
                            writeReport(["desk": "background", "pid": child.processIdentifier,
                                         "page": page != nil, "window": window != nil])
                        }
                        return
                    }
                    await load()
                    // Only our own process sends us an exit notification.
                    while child == nil && !Task.isCancelled {
                        try? await Task.sleep(for: .seconds(4))
                        guard !Task.isCancelled else { return }
                        let next = await probe()
                        guard !Task.isCancelled else { return }
                        if next == .offline { crashed(); return }
                        if next == .occupied { conflict(); return }
                    }
                    return
                case .occupied:
                    conflict()
                    return
                case .offline:
                    if child == nil {
                        guard start() else { return }
                        // Time spent choosing a folder does not count towards startup.
                        deadline = Date().addingTimeInterval(20)
                    }
                    if Date() > deadline { fail("The desk took too long to open."); return }
                    try? await Task.sleep(for: .milliseconds(100))
                }
            }
        }
    }

    func conflict() {
        fail("Another app is using port \(port). Close it and try again.", occupied: true)
    }

    func stopped(_ process: Process) {
        guard child === process else { return }
        child = nil
        if quitting {
            NSApp.reply(toApplicationShouldTerminate: true)
        } else if hidden && process.terminationReason == .exit && process.terminationStatus == 0 {
            // --quit-idle (and the desk's graceful signal shutdown) exits with 0.
            requestQuit()
        } else {
            crashed()
        }
    }

    func crashed() {
        if let lastCrash, Date().timeIntervalSince(lastCrash) < 60 {
            fail("The desk stopped again.")
        } else {
            lastCrash = Date()
            connect()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { !beganHidden }

    func windowWillClose(_ notification: Notification) {
        guard beganHidden, !quitting else { return }
        connection?.cancel()
        discardPage()
        backgroundMode()
        if child == nil { requestQuit() }
    }

    func requestQuit() {
        connection?.cancel()
        // Leave the main queue free to receive callbacks while AppKit waits.
        NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0)
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if quitting { return .terminateLater }
        quitting = true
        window?.orderOut(nil)
        connection?.cancel()
        capture?.cancel()
        page?.stopLoading()
        page = nil
        session.invalidateAndCancel()
        guard let child, child.isRunning else { return .terminateNow }
        // SIGTERM lets the desk send outstanding work. Its own limit is 25 seconds.
        child.terminate()
        let timeout = Timer(timeInterval: 28, repeats: false) { [weak self] _ in
            MainActor.assumeIsolated {
                guard self?.child === child else { return }
                if child.isRunning { kill(child.processIdentifier, SIGKILL) }
                NSApp.reply(toApplicationShouldTerminate: true)
            }
        }
        RunLoop.main.add(timeout, forMode: .common)
        RunLoop.main.add(timeout, forMode: .modalPanel)
        return .terminateLater
    }

    // The navigation delegate handles links. The rules also cover images, scripts and requests.
    func load() async {
        guard !hidden else { return }
        let rules = #"""
        [
          {"trigger":{"url-filter":".*"},"action":{"type":"block"}},
          {"trigger":{"url-filter":"^http://127[.]0[.]0[.]1:\#(port)/"},"action":{"type":"ignore-previous-rules"}}
        ]
        """#
        do {
            let config = WKWebViewConfiguration()
            config.preferences.isFraudulentWebsiteWarningEnabled = false
            let store: WKContentRuleListStore?
            if unseen {
                config.websiteDataStore = .nonPersistent()
                let dir = URL(fileURLWithPath: folder ?? files.currentDirectoryPath).appendingPathComponent(".desk/app/rules")
                try files.createDirectory(at: dir, withIntermediateDirectories: true)
                store = WKContentRuleListStore(url: dir)
            } else {
                store = .default()
            }
            let list = try await store?.compileContentRuleList(forIdentifier: "Desk", encodedContentRuleList: rules)
            guard !Task.isCancelled, !hidden else { return }
            guard let list, let url = URL(string: origin + "/") else {
                fail("The desk could not set up its page.")
                return
            }
            config.userContentController.add(list)
            let size = window?.contentView?.bounds ?? NSRect(x: 0, y: 0, width: 1360, height: 900)
            let web = WKWebView(frame: size, configuration: config)
            web.underPageBackgroundColor = background
            web.navigationDelegate = self
            if !unseen, let level = UserDefaults.standard.object(forKey: "Zoom") as? Double {
                web.pageZoom = level
            }
            page = web
            web.load(URLRequest(url: url))
        } catch {
            if !Task.isCancelled { fail("The desk could not set up its page.") }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if url.absoluteString.hasPrefix(origin + "/") {
            if action.targetFrame == nil {
                webView.load(action.request)
                return .cancel
            }
            return .allow
        }
        if !unseen, action.navigationType == .linkActivated, ["https", "http"].contains(url.scheme) {
            NSWorkspace.shared.open(url)
        }
        return .cancel
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation?) {
        guard webView === page, !quitting else { return }
        window?.contentView = webView
        window?.makeFirstResponder(webView)
        guard let shot else { return }
        capture?.cancel()
        capture = Task { await snapshot(webView, to: shot) }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation?, withError error: Error) {
        if page === webView && (error as NSError).code != NSURLErrorCancelled { fail("The desk could not load its page.") }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation?, withError error: Error) {
        self.webView(webView, didFailProvisionalNavigation: navigation, withError: error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if page === webView && !quitting { connect() }
    }

    func snapshot(_ web: WKWebView, to path: String) async {
        do {
            // didFinish comes before the live feed builds the list.
            let count = "document.querySelectorAll('#list .row[data-id]').length"
            for _ in 0..<150 {
                try await Task.sleep(for: .milliseconds(100))
                guard let slots = try await web.evaluateJavaScript(count) as? Int, slots > 0 else { continue }
                try await Task.sleep(for: .milliseconds(300))
                let image = try await web.takeSnapshot(configuration: nil)
                try Task.checkCancellation()
                guard let data = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: data),
                      let png = bitmap.representation(using: .png, properties: [:]) else { break }
                try png.write(to: URL(fileURLWithPath: path))
                report(["desk": child == nil ? "found" : "started", "title": web.title ?? "", "slots": slots])
                return
            }
            fail("The desk did not draw its slots.")
        } catch {
            if !Task.isCancelled { fail("Could not save the picture of the desk.") }
        }
    }

    func report(_ values: [String: Any]) {
        writeReport(values)
        requestQuit()
    }

    func writeReport(_ values: [String: Any]) {
        if let line = try? JSONSerialization.data(withJSONObject: values) {
            FileHandle.standardOutput.write(line + Data([10]))
        }
    }

    func menus() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let menu = NSMenu(title: title)
            let entry = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            entry.submenu = menu
            bar.addItem(entry)
            return menu
        }
        func item(_ menu: NSMenu, _ label: String, _ action: Selector, _ key: String = "",
                  _ modifiers: NSEvent.ModifierFlags = .command, target: AnyObject? = nil) {
            let item = menu.addItem(withTitle: label, action: action, keyEquivalent: key)
            item.keyEquivalentModifierMask = modifiers
            item.target = target
        }
        let app = menu("Art Desk")
        item(app, "About Art Desk", #selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        app.addItem(.separator())
        item(app, "Hide Art Desk", #selector(NSApplication.hide(_:)), "h")
        item(app, "Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option])
        item(app, "Show All", #selector(NSApplication.unhideAllApplications(_:)))
        app.addItem(.separator())
        item(app, "Quit Art Desk", #selector(NSApplication.terminate(_:)), "q")

        let edit = menu("Edit")
        item(edit, "Undo", Selector(("undo:")), "z")
        item(edit, "Redo", Selector(("redo:")), "z", [.command, .shift])
        edit.addItem(.separator())
        item(edit, "Cut", #selector(NSText.cut(_:)), "x")
        item(edit, "Copy", #selector(NSText.copy(_:)), "c")
        item(edit, "Paste", #selector(NSText.paste(_:)), "v")
        item(edit, "Select All", #selector(NSText.selectAll(_:)), "a")

        let view = menu("View")
        item(view, "Reload", #selector(reload), "r", target: self)
        view.addItem(.separator())
        item(view, "Actual Size", #selector(zoom), "0", target: self)
        item(view, "Zoom In", #selector(zoom), "+", target: self)
        item(view, "Zoom Out", #selector(zoom), "-", target: self)
        let equal = view.addItem(withTitle: "Zoom In", action: #selector(zoom), keyEquivalent: "=")
        equal.target = self
        equal.isHidden = true
        equal.allowsKeyEquivalentWhenHidden = true

        let desk = menu("Desk")
        item(desk, "Open in Browser", #selector(browser), "o", [.command, .shift], target: self)
        item(desk, "Show the Drawings in Finder", #selector(drawings), target: self)
        item(desk, "Show the Log", #selector(showLog), target: self)

        let windows = menu("Window")
        item(windows, "Minimize", #selector(NSWindow.performMiniaturize(_:)), "m")
        item(windows, "Zoom", #selector(NSWindow.performZoom(_:)))
        item(windows, "Close", #selector(NSWindow.performClose(_:)), "w")
        NSApp.mainMenu = bar
        NSApp.windowsMenu = windows
    }

    @objc func reload() {
        if let page { page.reload() } else { tryAgain() }
    }

    @objc func zoom(_ sender: NSMenuItem) {
        guard let page else { return }
        let key = sender.keyEquivalent
        let step = key == "-" ? -1 : 1
        let level = key == "0" ? 10 : min(30, max(5, Int((page.pageZoom * 10).rounded()) + step))
        page.pageZoom = Double(level) / 10
        UserDefaults.standard.set(page.pageZoom, forKey: "Zoom")
    }

    @objc func browser() {
        if page != nil, let url = URL(string: origin + "/") { NSWorkspace.shared.open(url) }
    }

    @objc func drawings() {
        if let folder { NSWorkspace.shared.open(URL(fileURLWithPath: folder + "/art", isDirectory: true)) }
    }

    @objc func showLog() {
        guard let url = logURL else { return }
        NSWorkspace.shared.open(files.fileExists(atPath: url.path) ? url : url.deletingLastPathComponent())
    }
}

@main
private enum ArtDesk {
    @MainActor static func main() {
        let desk = Desk()
        let app = NSApplication.shared
        // An app with a Dock icon until a start link says otherwise: one that turns into one later can
        // come up with a menu bar that does not answer.
        app.setActivationPolicy(unseen ? .prohibited : .regular)
        app.delegate = desk
        withExtendedLifetime(desk) { app.run() }
    }
}
