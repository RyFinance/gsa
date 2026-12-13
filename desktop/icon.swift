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
        c.setStrokeColor(CGColor(red:0.29,green:0.3,blue:0.33,alpha:1))
        c.setLineWidth(0.65)
        for y in [9,16,23] {
            c.move(to:CGPoint(x:6,y:y))
            c.addLine(to:CGPoint(x:26,y:y))
        }
        c.strokePath()
        c.setLineWidth(1.9)
        c.setStrokeColor(CGColor(red:0.57,green:0.71,blue:1,alpha:1))
        c.addLines(between:[[6,12],[10,16],[14,11],[21,20],[23,18],[26,23]].map{CGPoint(x:$0[0],y:$0[1])})
        c.strokePath()
        NSGraphicsContext.current=nil
        let name="icon_\(base)x\(base)"+(factor==2 ? "@2x":"")+".png"
        try rep.representation(using:.png,properties:[:])!.write(to:out.appendingPathComponent(name))
    }
}
