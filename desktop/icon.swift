import AppKit
let out=URL(fileURLWithPath:"dist/GSA.iconset")
try FileManager.default.createDirectory(at:out,withIntermediateDirectories:true)
for base in [16,32,128,256,512] {
    for factor in [1,2] {
        let n=base*factor
        let size=CGFloat(n)
        let rep=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:n,pixelsHigh:n,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.current=NSGraphicsContext(bitmapImageRep:rep)
        let c=NSGraphicsContext.current!.cgContext
        c.scaleBy(x:size/32,y:size/32)
        c.setFillColor(CGColor(red:0.055,green:0.069,blue:0.09,alpha:1))
        c.addPath(CGPath(roundedRect:CGRect(x:2,y:2,width:28,height:28),cornerWidth:6,cornerHeight:6,transform:nil))
        c.fillPath()
        c.translateBy(x:5.6,y:26)
        c.scaleBy(x:0.8,y:-0.8)
        c.setFillColor(CGColor(red:1,green:0.67,blue:0.25,alpha:1))
        c.addLines(between:[[7,1],[25,1],[22,6],[10,6],[5,14],[8,19],[17,19],[19,15],[11,15],[14,10],[26,10],[19,24],[5,24],[0,14]].map{CGPoint(x:$0[0],y:$0[1])})
        c.fillPath()
        NSGraphicsContext.current=nil
        let name="icon_\(base)x\(base)"+(factor==2 ? "@2x":"")+".png"
        try rep.representation(using:.png,properties:[:])!.write(to:out.appendingPathComponent(name))
    }
}
