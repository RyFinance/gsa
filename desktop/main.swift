import AppKit
import WebKit

let root = URL(string:"http://127.0.0.1:8876/")!
let resources = Bundle.main.resourceURL!
let app = NSApplication.shared

class Desktop: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate, NSWindowDelegate {
    var windows = [NSWindow]()
    var service: Process?
    let credentials = Pipe()
    var ready = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let main = NSMenu()
        main.addItem(withTitle:"Massive API Key…", action:#selector(sessionKey), keyEquivalent:"").target=self
        main.addItem(NSMenuItem.separator())
        main.addItem(withTitle:"Quit GSA", action:#selector(NSApplication.terminate(_:)), keyEquivalent:"q")
        menu.addItem(withTitle:"GSA", action:nil, keyEquivalent:"").submenu = main
        let edit = NSMenu()
        for (name,key) in [("Undo","z"),("Cut","x"),("Copy","c"),("Paste","v"),("Select All","a")] {
            edit.addItem(withTitle:name, action:Selector(name.prefix(1).lowercased()+name.dropFirst().replacingOccurrences(of:" ", with:"")+":"), keyEquivalent:key)
        }
        menu.addItem(withTitle:"Edit",action:nil,keyEquivalent:"").submenu = edit
        let window = NSMenu()
        window.addItem(withTitle:"New Window",action:#selector(newWindow),keyEquivalent:"n").target = self
        window.addItem(withTitle:"Close",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        menu.addItem(withTitle:"Window",action:nil,keyEquivalent:"").submenu = window
        app.mainMenu = menu
        app.windowsMenu = window
        startService()
    }
    func fail(_ msg:String) {
        let alert = NSAlert()
        alert.messageText = "GSA could not open the local service"
        alert.informativeText = msg
        alert.runModal()
        app.terminate(nil)
    }
    @objc func sessionKey() {
        guard ready, service?.isRunning==true else{return}
        let alert=NSAlert()
        alert.messageText="Massive Stocks"
        alert.informativeText="Session only. Use Intraday → Massive for US stocks. Changing or clearing the key takes effect within ten seconds."
        let field=NSSecureTextField(frame:NSRect(x:0,y:0,width:330,height:26))
        field.placeholderString="API key"
        alert.accessoryView=field
        alert.window.initialFirstResponder=field
        alert.addButton(withTitle:"Use for session")
        alert.addButton(withTitle:"Cancel")
        alert.addButton(withTitle:"Clear key")
        let choice=alert.runModal()
        defer { field.stringValue="" }
        if choice == .alertSecondButtonReturn {return}
        let key=choice == .alertFirstButtonReturn ? field.stringValue.trimmingCharacters(in:.whitespacesAndNewlines) : ""
        if (choice == .alertFirstButtonReturn && key.isEmpty) || key.contains(where:{$0.isWhitespace}) {NSSound.beep();return}
        do { try credentials.fileHandleForWriting.write(contentsOf:Data((key+"\n").utf8)) }
        catch { NSSound.beep() }
    }
    func startService(){
        do {
            let path = try String(contentsOf:resources.appendingPathComponent("node-path"),encoding:.utf8).trimmingCharacters(in:.whitespacesAndNewlines)
            let p = Process()
            p.executableURL = URL(fileURLWithPath:path)
            p.arguments = [resources.appendingPathComponent("server.mjs").path]
            p.standardInput=credentials
            p.environment = ProcessInfo.processInfo.environment.merging(["GSA_PORT":"8876","GSA_NATIVE":"1"]){_,fixed in fixed}
            try p.run()
            service=p
            check(40)
        } catch { fail(error.localizedDescription) }
    }
    func check(_ attempts:Int) {
        var req=URLRequest(url:root.appendingPathComponent("health"))
        req.timeoutInterval=1
        URLSession.shared.dataTask(with:req){data,_,_ in
            DispatchQueue.main.async {
                if let data=data, let json = try? JSONSerialization.jsonObject(with:data) as? [String:Any],
                   json["app"] as? String == "GSA", json["pid"] as? Int32 == self.service?.processIdentifier {
                    self.ready=true
                    self.newWindow()
                } else if attempts>0 && self.service?.isRunning==true {
                    DispatchQueue.main.asyncAfter(deadline:.now()+0.15){self.check(attempts-1)}
                } else { self.fail("Check the Node installation and ensure port 8876 is free.") }
            }
        }.resume()
    }
    @objc func newWindow() {
        let view=makeWindow(WKWebViewConfiguration())
        view.load(URLRequest(url:root))
    }
    func makeWindow(_ config:WKWebViewConfiguration)->WKWebView {
        let view=WKWebView(frame:.zero,configuration:config)
        view.uiDelegate=self
        view.navigationDelegate=self
        let screen=NSScreen.main?.visibleFrame.size ?? CGSize(width:1440,height:900)
        let w=NSWindow(contentRect:NSRect(x:0,y:0,width:min(1580,screen.width-36),height:min(1000,screen.height-54)), styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        w.title="GSA"
        w.contentView=view
        w.minSize=NSSize(width:740,height:510)
        w.appearance=NSAppearance(named:.darkAqua)
        w.isReleasedWhenClosed=false
        w.delegate=self
        w.center()
        w.makeKeyAndOrderFront(nil)
        windows.append(w)
        app.activate(ignoringOtherApps:true)
        return view
    }
    func webView(_ webView:WKWebView, createWebViewWith configuration:WKWebViewConfiguration, for action:WKNavigationAction, windowFeatures:WKWindowFeatures)->WKWebView? {
        guard let u=action.request.url else{return nil}
        if u.absoluteString.hasPrefix(root.absoluteString){return makeWindow(configuration)}
        if u.scheme=="https"{ NSWorkspace.shared.open(u) }
        return nil
    }
    func webView(_ webView:WKWebView, decidePolicyFor action:WKNavigationAction, decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        guard let url=action.request.url else{decisionHandler(.cancel);return}
        if action.shouldPerformDownload && url.scheme=="blob"{decisionHandler(.download);return}
        if url.absoluteString.hasPrefix(root.absoluteString){decisionHandler(.allow);return}
        if url.scheme=="https"{NSWorkspace.shared.open(url)}
        decisionHandler(.cancel)
    }
    func webView(_ webView:WKWebView,navigationAction:WKNavigationAction,didBecome download:WKDownload){download.delegate=self}
    func download(_ download:WKDownload,decideDestinationUsing response:URLResponse,suggestedFilename:String,completionHandler:@escaping(URL?)->Void){
        let p=NSSavePanel()
        p.nameFieldStringValue=suggestedFilename
        completionHandler(p.runModal() == .OK ? p.url:nil)
    }
    func webView(_ webView:WKWebView, runOpenPanelWith parameters:WKOpenPanelParameters, initiatedByFrame frame:WKFrameInfo, completionHandler:@escaping([URL]?)->Void) {
        let p=NSOpenPanel()
        completionHandler(p.runModal() == .OK ? p.urls:nil)
    }
    func windowWillClose(_ notification:Notification){windows.removeAll{$0 === notification.object as? NSWindow}}
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool {true}
    func applicationWillTerminate(_ notification:Notification){if let p=service,p.isRunning{p.terminate()}}
}
let desktop=Desktop()
app.delegate=desktop
app.setActivationPolicy(.regular)
app.run()
