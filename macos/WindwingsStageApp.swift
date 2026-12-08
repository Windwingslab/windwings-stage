import AppKit
import Foundation
import WebKit

final class WindwingsAppDelegate: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
  private var window: NSWindow!
  private var webView: WKWebView!
  private var serverProcess: Process?
  private var ownsServerProcess = false
  private let port = 5175
  private let stageURL = URL(string: "http://127.0.0.1:5175/")!
  private let healthURL = URL(string: "http://127.0.0.1:5175/api/lan-info")!
  private let logFilePath: String = {
    let logsDir = (NSHomeDirectory() as NSString).appendingPathComponent("Library/Logs")
    try? FileManager.default.createDirectory(atPath: logsDir, withIntermediateDirectories: true)
    return (logsDir as NSString).appendingPathComponent("WindwingsStage.log")
  }()

  func applicationDidFinishLaunching(_ notification: Notification) {
    NSApp.setActivationPolicy(.regular)
    setupMenuBar()
    setupWindowAndWebView()
    startOrReuseBackendAndLoad()
    NSApp.activate(ignoringOtherApps: true)
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    return true
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
    if !flag {
      window.makeKeyAndOrderFront(nil)
    }
    NSApp.activate(ignoringOtherApps: true)
    return true
  }

  func applicationWillTerminate(_ notification: Notification) {
    if ownsServerProcess, let proc = serverProcess, proc.isRunning {
      proc.terminate()
      let deadline = Date().addingTimeInterval(0.8)
      while proc.isRunning && Date() < deadline {
        Thread.sleep(forTimeInterval: 0.05)
      }
      if proc.isRunning {
        kill(proc.processIdentifier, SIGKILL)
      }
    }
  }

  // MARK: - Window & WKWebView Setup

  private func setupWindowAndWebView() {
    let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    let winW = min(1480.0, max(1180.0, screenFrame.width * 0.88))
    let winH = min(920.0, max(760.0, screenFrame.height * 0.88))
    let originX = screenFrame.origin.x + (screenFrame.width - winW) * 0.5
    let originY = screenFrame.origin.y + (screenFrame.height - winH) * 0.5

    let style: NSWindow.StyleMask = [.titled, .closable, .miniaturizable, .resizable]
    window = NSWindow(
      contentRect: NSRect(x: originX, y: originY, width: winW, height: winH),
      styleMask: style,
      backing: .buffered,
      defer: false
    )
    window.title = "风翮 WINDWINGS STAGE"
    window.minSize = NSSize(width: 1024, height: 660)
    window.appearance = NSAppearance(named: .darkAqua)
    window.backgroundColor = NSColor(red: 0.012, green: 0.012, blue: 0.012, alpha: 1.0)
    window.isReleasedWhenClosed = false
    window.collectionBehavior = [.fullScreenPrimary]

    let config = WKWebViewConfiguration()
    config.websiteDataStore = .default()
    config.mediaTypesRequiringUserActionForPlayback = []
    config.preferences.setValue(true, forKey: "developerExtrasEnabled")

    webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
    webView.autoresizingMask = [.width, .height]
    webView.uiDelegate = self
    webView.navigationDelegate = self
    webView.allowsMagnification = false
    webView.setValue(false, forKey: "drawsBackground")

    window.contentView?.addSubview(webView)
    window.makeKeyAndOrderFront(nil)
  }

  // MARK: - Native Menu Bar

  private func setupMenuBar() {
    let mainMenu = NSMenu()

    // App Menu
    let appMenuItem = NSMenuItem()
    let appMenu = NSMenu(title: "风翮 WINDWINGS STAGE")
    appMenu.addItem(withTitle: "关于 风翮 WINDWINGS STAGE", action: #selector(showAboutPanel), keyEquivalent: "")
    appMenu.addItem(NSMenuItem.separator())
    appMenu.addItem(withTitle: "隐藏 风翮", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    appMenu.addItem(NSMenuItem.separator())
    appMenu.addItem(withTitle: "退出 风翮 WINDWINGS STAGE", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    appMenuItem.submenu = appMenu
    mainMenu.addItem(appMenuItem)

    // Edit Menu (enables Cmd+C/V/X/A/Z inside WKWebView inputs)
    let editMenuItem = NSMenuItem()
    let editMenu = NSMenu(title: "编辑")
    editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
    editMenu.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
    editMenu.addItem(NSMenuItem.separator())
    editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    editMenu.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
    editMenuItem.submenu = editMenu
    mainMenu.addItem(editMenuItem)

    // View Menu
    let viewMenuItem = NSMenuItem()
    let viewMenu = NSMenu(title: "视图")
    let reloadItem = NSMenuItem(title: "刷新舞台", action: #selector(reloadStage), keyEquivalent: "r")
    reloadItem.target = self
    viewMenu.addItem(reloadItem)

    let fsItem = NSMenuItem(title: "切换全屏演出", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
    fsItem.keyEquivalentModifierMask = [.command, .control]
    viewMenu.addItem(fsItem)

    viewMenu.addItem(NSMenuItem.separator())

    let chromeItem = NSMenuItem(title: "在 Chrome 浏览器打开舞台", action: #selector(openInBrowser), keyEquivalent: "b")
    chromeItem.keyEquivalentModifierMask = [.command, .shift]
    chromeItem.target = self
    viewMenu.addItem(chromeItem)

    let logItem = NSMenuItem(title: "查看后台运行日志", action: #selector(openLogFile), keyEquivalent: "l")
    logItem.keyEquivalentModifierMask = [.command, .shift]
    logItem.target = self
    viewMenu.addItem(logItem)

    viewMenuItem.submenu = viewMenu
    mainMenu.addItem(viewMenuItem)

    // Window Menu
    let winMenuItem = NSMenuItem()
    let winMenu = NSMenu(title: "窗口")
    winMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    winMenu.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
    winMenuItem.submenu = winMenu
    mainMenu.addItem(winMenuItem)

    NSApp.mainMenu = mainMenu
  }

  @objc private func showAboutPanel() {
    let alert = NSAlert()
    alert.messageText = "风翮 WINDWINGS STAGE"
    alert.informativeText = "实时互动 3D 演出现场与人像特效工作台\n本地服务端口：http://127.0.0.1:\(port)\nOBS WebSocket 通道：ws://127.0.0.1:4455"
    alert.alertStyle = .informational
    alert.addButton(withTitle: "确定")
    alert.runModal()
  }

  @objc private func reloadStage() {
    webView.reload()
  }

  @objc private func openInBrowser() {
    let chromeURL = URL(fileURLWithPath: "/Applications/Google Chrome.app")
    if FileManager.default.fileExists(atPath: chromeURL.path) {
      let cfg = NSWorkspace.OpenConfiguration()
      NSWorkspace.shared.open([stageURL], withApplicationAt: chromeURL, configuration: cfg, completionHandler: nil)
    } else {
      NSWorkspace.shared.open(stageURL)
    }
  }

  @objc private func openLogFile() {
    NSWorkspace.shared.open(URL(fileURLWithPath: logFilePath))
  }

  // MARK: - Bundled Node Backend Lifecycle

  private func appendLog(_ message: String) {
    let line = "[\(ISO8601DateFormatter().string(from: Date()))] \(message)\n"
    guard let data = line.data(using: .utf8) else { return }
    if FileManager.default.fileExists(atPath: logFilePath) {
      if let handle = FileHandle(forWritingAtPath: logFilePath) {
        handle.seekToEndOfFile()
        handle.write(data)
        try? handle.close()
      }
    } else {
      try? data.write(to: URL(fileURLWithPath: logFilePath))
    }
  }

  private func findNodeBinary() -> String? {
    let candidates = [
      (NSHomeDirectory() as NSString).appendingPathComponent(".local/bin/node"),
      "/opt/homebrew/bin/node",
      "/usr/local/bin/node",
      "/usr/bin/node",
    ]
    for path in candidates {
      if FileManager.default.isExecutableFile(atPath: path) {
        return path
      }
    }
    return nil
  }

  private func checkBackendReady(completion: @escaping (Bool) -> Void) {
    let cfg = URLSessionConfiguration.ephemeral
    cfg.timeoutIntervalForRequest = 0.45
    cfg.timeoutIntervalForResource = 0.6
    let session = URLSession(configuration: cfg)
    var req = URLRequest(url: healthURL)
    req.cachePolicy = .reloadIgnoringLocalCacheData
    session.dataTask(with: req) { _, response, error in
      let ok = error == nil && (response as? HTTPURLResponse)?.statusCode == 200
      session.invalidateAndCancel()
      DispatchQueue.main.async {
        completion(ok)
      }
    }.resume()
  }

  private func startOrReuseBackendAndLoad() {
    checkBackendReady { [weak self] alreadyRunning in
      guard let self = self else { return }
      if alreadyRunning {
        self.appendLog("Reusing existing Windwings Stage server on port \(self.port)")
        self.loadStagePage()
        return
      }
      self.spawnBundledServer()
      self.pollUntilReady(attemptsLeft: 60)
    }
  }

  private func spawnBundledServer() {
    guard let nodeBin = findNodeBinary() else {
      appendLog("ERROR: Node binary not found")
      showFatalError("未找到 Node.js 运行环境，请确认已安装 Node。")
      return
    }

    guard let resPath = Bundle.main.resourcePath else {
      appendLog("ERROR: Bundle resourcePath missing")
      showFatalError("应用资源目录缺失，请重新构建应用。")
      return
    }

    let webRoot = (resPath as NSString).appendingPathComponent("web")
    let serverScript = (webRoot as NSString).appendingPathComponent("server/serve-dist.mjs")
    let distDir = (webRoot as NSString).appendingPathComponent("dist")
    let phoneHtml = (webRoot as NSString).appendingPathComponent("server/phone-page.html")

    guard FileManager.default.fileExists(atPath: serverScript) else {
      appendLog("ERROR: Missing server script at \(serverScript)")
      showFatalError("内置舞台服务脚本缺失：\(serverScript)")
      return
    }

    // Truncate / prepare log file for fresh launch
    try? "=== Windwings Stage App Launch (\(Date())) ===\n".write(
      toFile: logFilePath,
      atomically: true,
      encoding: .utf8
    )

    let proc = Process()
    proc.executableURL = URL(fileURLWithPath: nodeBin)
    proc.arguments = [serverScript]
    proc.currentDirectoryURL = URL(fileURLWithPath: webRoot)

    var env = ProcessInfo.processInfo.environment
    env["WINDWINGS_DIST_DIR"] = distDir
    env["WINDWINGS_PHONE_HTML"] = phoneHtml
    env["WINDWINGS_PORT"] = String(port)
    proc.environment = env

    if let logHandle = FileHandle(forWritingAtPath: logFilePath) {
      logHandle.seekToEndOfFile()
      proc.standardOutput = logHandle
      proc.standardError = logHandle
    }

    do {
      try proc.run()
      serverProcess = proc
      ownsServerProcess = true
      appendLog("Started bundled server pid=\(proc.processIdentifier) using \(nodeBin)")
    } catch {
      appendLog("ERROR: Failed to launch node server: \(error.localizedDescription)")
      showFatalError("启动本地舞台服务失败：\(error.localizedDescription)")
    }
  }

  private func pollUntilReady(attemptsLeft: Int) {
    checkBackendReady { [weak self] ready in
      guard let self = self else { return }
      if ready {
        self.appendLog("Backend ready on port \(self.port); loading stage UI")
        self.loadStagePage()
        return
      }
      if attemptsLeft <= 1 {
        self.appendLog("ERROR: Timed out waiting for backend on port \(self.port)")
        self.showFatalError("本地舞台服务启动超时，请点击菜单“查看后台运行日志”排查。")
        return
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
        self.pollUntilReady(attemptsLeft: attemptsLeft - 1)
      }
    }
  }

  private func loadStagePage() {
    var req = URLRequest(url: stageURL)
    req.cachePolicy = .reloadIgnoringLocalCacheData
    webView.load(req)
  }

  private func showFatalError(_ msg: String) {
    let html = """
    <!doctype html><html><body style="margin:0;background:#030303;color:#f7f8f8;font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">
      <div style="max-width:420px;padding:24px;border:1px solid #23252a;border-radius:8px;background:#0f1011;">
        <div style="color:#FF5900;font-size:12px;letter-spacing:0.12em;margin-bottom:8px;">WINDWINGS STAGE</div>
        <div style="font-size:15px;font-weight:600;margin-bottom:8px;">启动提示</div>
        <div style="font-size:13px;color:#8a8f98;line-height:1.6;">\(msg)</div>
      </div>
    </body></html>
    """
    webView.loadHTMLString(html, baseURL: nil)
  }

  // MARK: - WKUIDelegate (Camera/Mic Permissions, File Upload, External Links, Dialogs)

  @available(macOS 12.0, *)
  func webView(
    _ webView: WKWebView,
    requestMediaCapturePermissionFor origin: WKSecurityOrigin,
    initiatedByFrame frame: WKFrameInfo,
    type: WKMediaCaptureType,
    decisionHandler: @escaping (WKPermissionDecision) -> Void
  ) {
    decisionHandler(.grant)
  }

  func webView(
    _ webView: WKWebView,
    runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping ([URL]?) -> Void
  ) {
    let panel = NSOpenPanel()
    panel.canChooseFiles = true
    panel.canChooseDirectories = parameters.allowsDirectories
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.beginSheetModal(for: window) { response in
      completionHandler(response == .OK ? panel.urls : nil)
    }
  }

  func webView(
    _ webView: WKWebView,
    createWebViewWith configuration: WKWebViewConfiguration,
    for navigationAction: WKNavigationAction,
    windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let url = navigationAction.request.url {
      NSWorkspace.shared.open(url)
    }
    return nil
  }

  func webView(
    _ webView: WKWebView,
    runJavaScriptAlertPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping () -> Void
  ) {
    let alert = NSAlert()
    alert.messageText = "风翮 WINDWINGS STAGE"
    alert.informativeText = message
    alert.addButton(withTitle: "确定")
    alert.beginSheetModal(for: window) { _ in
      completionHandler()
    }
  }

  func webView(
    _ webView: WKWebView,
    runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping (Bool) -> Void
  ) {
    let alert = NSAlert()
    alert.messageText = "风翮 WINDWINGS STAGE"
    alert.informativeText = message
    alert.addButton(withTitle: "确定")
    alert.addButton(withTitle: "取消")
    alert.beginSheetModal(for: window) { response in
      completionHandler(response == .alertFirstButtonReturn)
    }
  }

  // MARK: - WKNavigationDelegate & WKDownloadDelegate (JSON Export)

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationAction: WKNavigationAction,
    preferences: WKWebpagePreferences,
    decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void
  ) {
    if navigationAction.shouldPerformDownload {
      decisionHandler(.download, preferences)
      return
    }
    decisionHandler(.allow, preferences)
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationResponse: WKNavigationResponse,
    decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
  ) {
    if !navigationResponse.canShowMIMEType {
      decisionHandler(.download)
    } else {
      decisionHandler(.allow)
    }
  }

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
    download.delegate = self
  }

  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
    download.delegate = self
  }

  func download(
    _ download: WKDownload,
    decideDestinationUsing response: URLResponse,
    suggestedFilename: String,
    completionHandler: @escaping (URL?) -> Void
  ) {
    let panel = NSSavePanel()
    panel.nameFieldStringValue = suggestedFilename.isEmpty ? "windwings-stage.json" : suggestedFilename
    panel.beginSheetModal(for: window) { resp in
      completionHandler(resp == .OK ? panel.url : nil)
    }
  }
}

let app = NSApplication.shared
let delegate = WindwingsAppDelegate()
app.delegate = delegate
app.run()
