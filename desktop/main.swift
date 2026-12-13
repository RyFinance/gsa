import AppKit
import WebKit

let root = URL(string:"http://127.0.0.1:8876/")!
let resources = Bundle.main.resourceURL!
let app = NSApplication.shared

class Desktop: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate, NSWindowDelegate {
    var windows = [NSWindow]()
    var service: Process?
    let credentials = Pipe()
    let responses = Pipe()
    var buffer = Data()
    var callbacks = [String:([String:Any])->Void]()
    var connected = false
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
        do { try send(["kind":"massive","key":key]) }
        catch { NSSound.beep() }
    }
    func startService(){
        do {
            let path = try String(contentsOf:resources.appendingPathComponent("node-path"),encoding:.utf8).trimmingCharacters(in:.whitespacesAndNewlines)
            let p = Process()
            p.executableURL = URL(fileURLWithPath:path)
            p.arguments = [resources.appendingPathComponent("server.mjs").path]
            p.standardInput=credentials
            p.standardOutput=responses
            responses.fileHandleForReading.readabilityHandler = { [weak self] h in
                let data=h.availableData
                if data.isEmpty { h.readabilityHandler=nil; return }
                DispatchQueue.main.async { self?.receive(data) }
            }
            p.terminationHandler = { _ in
                DispatchQueue.main.async {
                    if self.ready {
                        self.ready=false
                        self.fail("Service stopped. Check any open orders directly with your broker.")
                    }
                }
            }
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
        let config=WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"trading")
        let view=makeWindow(config)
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
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply {
        guard ready && connected else{return .terminateNow}
        let alert=NSAlert()
        alert.messageText="End broker monitoring?"
        alert.informativeText="Open orders may still fill at the broker. Quitting disarms this session and stops updates."
        alert.addButton(withTitle:"Stay connected")
        alert.addButton(withTitle:"Quit")
        return alert.runModal() == .alertSecondButtonReturn ? .terminateNow : .terminateCancel
    }
    func applicationWillTerminate(_ notification:Notification){ready=false;if let p=service,p.isRunning{p.terminate()}}
}
extension Desktop: WKScriptMessageHandlerWithReply {
    func send(_ body:[String:Any]) throws {
        var data=try JSONSerialization.data(withJSONObject:body)
        data.append(10)
        try credentials.fileHandleForWriting.write(contentsOf:data)
    }
    func receive(_ data:Data){
        buffer.append(data)
        while let end=buffer.firstIndex(of:10) {
            let line=buffer.prefix(upTo:end)
            buffer.removeSubrange(...end)
            guard let json=try? JSONSerialization.jsonObject(with:line) as? [String:Any],
                  let id=json["id"] as? String, let callback=callbacks.removeValue(forKey:id) else {continue}
            if let view=json["view"] as? [String:Any]{connected=view["route"] != nil}
            callback(json)
        }
    }
    func brokerCall(_ body:[String:Any],_ reply:@escaping(Any?,String?)->Void) {
        var request=body
        let id=UUID().uuidString
        request["id"]=id
        callbacks[id]={ json in
            if let confirmation=json["confirmation"] as? String,let nonce=json["nonce"] as? String {
                let alert=NSAlert()
                alert.alertStyle = .warning
                let kind=body["kind"] as? String ?? ""
                let button=["arm":"Arm account","preview":"Submit order","cancel":"Request cancellation","resume":"Release stop"][kind] ?? "Confirm"
                alert.messageText=button+"?"
                alert.informativeText=confirmation
                alert.addButton(withTitle:"Go back")
                alert.addButton(withTitle:button)
                if alert.runModal() == .alertSecondButtonReturn {
                    self.brokerCall(["kind":"commit","nonce":nonce],reply)
                }else{reply(nil,"Review dismissed.")}
            }else{reply(json,nil)}
        }
        do {try send(request)}
        catch {callbacks.removeValue(forKey:id);reply(nil,"Service unavailable. Check the broker directly.")}
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping(Any?,String?)->Void){
        guard ready,service?.isRunning==true,message.frameInfo.isMainFrame,
              message.frameInfo.request.url?.absoluteString.hasPrefix(root.absoluteString)==true,
              var body=message.body as? [String:Any],let kind=body["kind"] as? String,
              ["connect","state","sync","arm","disarm","preview","cancel","stop","resume","disconnect"].contains(kind)
        else {replyHandler(nil,"Unavailable");return}
        if kind=="connect" {
            guard let route=body["route"] as? String else{replyHandler(nil,"Select a broker.");return}
            let names:[String]
            switch route {
            case "Alpaca Paper","Alpaca Live":names=["API key ID","Secret key"]
            case "IBKR":names=["Account number (U or DU)","Local TWS or Gateway port"]
            case "Questrade":names=["Account number","Access token","API server URL"]
            default:replyHandler(nil,"Unknown route.");return
            }
            let alert=NSAlert()
            alert.messageText=route+" · Connect read-only"
            alert.informativeText="Session only. Credentials are cleared on disconnect. Verify the account and endpoint before continuing."
            let box=NSView(frame:NSRect(x:0,y:0,width:345,height:36*names.count))
            var fields=[NSTextField]()
            for (i,name) in names.enumerated(){
                let frame=NSRect(x:0,y:(names.count-i-1)*36,width:345,height:28)
                let field:NSTextField = (route.hasPrefix("Alpaca") || name=="Access token") ? NSSecureTextField(frame:frame) : NSTextField(frame:frame)
                field.placeholderString=name
                fields.append(field)
                box.addSubview(field)
            }
            alert.accessoryView=box
            alert.window.initialFirstResponder=fields.first
            alert.addButton(withTitle:"Connect")
            alert.addButton(withTitle:"Cancel")
            defer {fields.forEach{$0.stringValue=""}}
            guard alert.runModal() == .alertFirstButtonReturn else{replyHandler(nil,"Connection canceled.");return}
            body=["kind":kind,"route":route,"fields":fields.map{$0.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)}]
        }
        brokerCall(body,replyHandler)
    }
}
let desktop=Desktop()
app.delegate=desktop
app.setActivationPolicy(.regular)
app.run()
