import AppKit
import WebKit
import Security

let providers = [("massive","Massive Stocks"),("fmp","Financial Modeling Prep"),("fred","FRED"),("finnhub","Finnhub"),("alpaca","Alpaca Paper"),("sec","SEC contact email")]
enum DataVault {
    static func query(_ id:String)->[String:Any]{
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.ryfinance.gsa.market", kSecAttrAccount as String:id]
    }
    static func read(_ id:String)->[String]? {
        guard Bundle.main.bundleIdentifier=="com.ryfinance.gsa" else{return nil}
        var q=query(id)
        q[kSecReturnData as String]=true
        q[kSecMatchLimit as String]=kSecMatchLimitOne
        var result:CFTypeRef?
        let status=SecItemCopyMatching(q as CFDictionary,&result)
        guard status==errSecSuccess,let data=result as? Data else{return nil}
        return try? JSONDecoder().decode([String].self,from:data)
    }
    static func valid(_ id:String,_ values:[String])->Bool {
        guard providers.contains(where:{$0.0==id}),values.count==(id=="alpaca" ? 2:1),
              values.allSatisfy({!$0.isEmpty && $0.count<=512 && $0.utf8.allSatisfy({$0>32 && $0<127})}) else{return false}
        if id=="sec" {return values[0].range(of:"^[^@]+@[^@]+\\.[^@]+$",options:.regularExpression) != nil}
        if id=="alpaca" {return values[0].hasPrefix("PK")}
        return true
    }
    static func save(_ id:String,_ values:[String],initial:Bool=false)->Bool {
        guard Bundle.main.bundleIdentifier=="com.ryfinance.gsa" else{return false}
        let q=query(id)
        if values.isEmpty && !initial {
            let status=SecItemDelete(q as CFDictionary)
            return status==errSecSuccess || status==errSecItemNotFound
        }
        guard valid(id,values),let data=try? JSONEncoder().encode(values) else{return false}
        var item=q
        item[kSecValueData as String]=data
        item[kSecAttrLabel as String]="GSA · "+id
        let status=SecItemAdd(item as CFDictionary,nil)
        if status==errSecDuplicateItem && !initial {
            return SecItemUpdate(q as CFDictionary,[kSecValueData as String:data] as CFDictionary)==errSecSuccess
        }
        return status==errSecSuccess
    }
}
// Initial setup accepts one JSON record over stdin. Never pass a key as a command argument.
if CommandLine.arguments.dropFirst().first=="--import-data" {
    guard let line=readLine(),let items=try? JSONDecoder().decode([String:[String]].self,from:Data(line.utf8)),
          !items.isEmpty,items.allSatisfy({DataVault.valid($0.key,$0.value)}) else {exit(2)}
    var ok=true
    for (id,values) in items {
        let saved=DataVault.save(id,values,initial:true)
        print(id,saved ? "saved":"unchanged")
        if !saved{ok=false}
    }
    exit(ok ? 0:1)
}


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
        let dataMenu=NSMenu()
        for (id,name) in providers {
            let item=dataMenu.addItem(withTitle:name+"…",action:#selector(dataKey(_:)),keyEquivalent:"")
            item.representedObject=id
            item.target=self
        }
        main.addItem(withTitle:"Data Connections",action:nil,keyEquivalent:"").submenu=dataMenu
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
    @objc func dataKey(_ item:NSMenuItem) {
        guard ready,service?.isRunning==true,let id=item.representedObject as? String else{return}
        let alert=NSAlert()
        alert.messageText=item.title
        let saved=DataVault.read(id) != nil
        alert.informativeText=(saved ? "Saved in Keychain. Replace or remove it here. " : "Saved in your Mac login Keychain. ")+(id=="sec" ? "Sent to SEC EDGAR to identify requests." : id=="alpaca" ? "Paper keys only. Disconnect existing broker sessions separately." : "Open DATA to verify access.")
        let names=id=="alpaca" ? ["Paper key ID","Paper secret"]:[id=="sec" ? "Contact email":"API key"]
        let box=NSView(frame:NSRect(x:0,y:0,width:350,height:names.count*36))
        var fields=[NSTextField]()
        for (i,name) in names.enumerated(){
            let rect=NSRect(x:0,y:(names.count-i-1)*36,width:350,height:28)
            let field:NSTextField=id=="sec" ? NSTextField(frame:rect) : NSSecureTextField(frame:rect)
            field.placeholderString=name
            box.addSubview(field)
            fields.append(field)
        }
        alert.accessoryView=box
        alert.window.initialFirstResponder=fields.first
        alert.addButton(withTitle:"Save")
        alert.addButton(withTitle:"Cancel")
        if saved {alert.addButton(withTitle:"Remove")}
        let choice=alert.runModal()
        defer{fields.forEach{$0.stringValue=""}}
        guard choice == .alertFirstButtonReturn || choice == .alertThirdButtonReturn else{return}
        let values=choice == .alertThirdButtonReturn ? [] : fields.map{$0.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)}
        guard DataVault.save(id,values) else {
            let error=NSAlert()
            error.messageText="Could not update connection"
            error.informativeText="Check the fields and Keychain permissions."
            error.runModal()
            return
        }
        do {try send(["kind":"configure","provider":id,"values":values])} catch {NSSound.beep()}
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
            for (id,_) in providers {
                if let values=DataVault.read(id){try send(["kind":"configure","provider":id,"values":values])}
            }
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
              ["research","connect","state","sync","arm","disarm","preview","cancel","stop","resume","disconnect"].contains(kind)
        else {replyHandler(nil,"Unavailable");return}
        if kind=="research"{
            guard let dataset=body["dataset"] as? String,let symbol=body["symbol"] as? String else{replyHandler(nil,"Invalid request");return}
            brokerCall(["kind":"research","dataset":dataset,"symbol":symbol],replyHandler)
            return
        }
        if kind=="connect" {
            guard let route=body["route"] as? String else{replyHandler(nil,"Select a broker.");return}
            if route=="Alpaca Paper",let keys=DataVault.read("alpaca") {
                let alert=NSAlert()
                alert.messageText="Connect Alpaca Paper using the saved data keys?"
                alert.informativeText="Starts disarmed. This connection uses the paper endpoint only."
                alert.addButton(withTitle:"Cancel")
                alert.addButton(withTitle:"Connect paper account")
                guard alert.runModal() == .alertSecondButtonReturn else{replyHandler(nil,"Connection canceled.");return}
                brokerCall(["kind":kind,"route":route,"fields":keys],replyHandler)
                return
            }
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
