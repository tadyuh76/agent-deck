// Turns the PDF pictures inside a Quick Look preview into PNGs, which every phone can show.
ObjC.import('AppKit');
function run([folder]){
  const files=$.NSFileManager.defaultManager.contentsOfDirectoryAtPathError(folder,null);
  for(let i=0;i<files.count;i++){
    const name=files.objectAtIndex(i).js;if(!/\.pdf$/i.test(name))continue;
    const page=$.NSPDFImageRep.imageRepWithData($.NSData.dataWithContentsOfFile(folder+'/'+name));if(page.isNil())continue;
    const w=page.bounds.size.width,h=page.bounds.size.height,k=Math.min(3,2400/Math.max(w,h)),W=Math.max(1,Math.round(w*k)),H=Math.max(1,Math.round(h*k));
    const out=$.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null,W,H,8,4,true,false,$.NSDeviceRGBColorSpace,0,0);
    $.NSGraphicsContext.saveGraphicsState;
    $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(out));
    page.drawInRect($.NSMakeRect(0,0,W,H));
    $.NSGraphicsContext.restoreGraphicsState;
    out.representationUsingTypeProperties($.NSBitmapImageFileTypePNG,$({})).writeToFileAtomically(folder+'/'+name.replace(/\.pdf$/i,'.png'),true);
  }
}
