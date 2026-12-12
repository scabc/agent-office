import React from 'react';
import type { AttachmentRef, ImageReviewPin } from '@shared/types';
export function ReviewImagePins({images,pins,add}: {
  images: AttachmentRef[]; pins: ImageReviewPin[]; add?: (p: Omit<ImageReviewPin,'note'>) => void;
}) {
  return <div className="dr-images dr-pin-images">{images.filter(r=>r.isImage && /^att-[\w-]+$/.test(r.id)).map((r)=>{
    const src='/api/uploads/'+encodeURIComponent(r.id);
    return <figure key={r.id}>
      <div className="dr-pin-surface">
        {add ? <button type="button" className="dr-pin-target" aria-label={'标注 '+r.name}
          onClick={(e)=>{
            const b=e.currentTarget.querySelector('img')?.getBoundingClientRect();
            if (!b?.width || !b.height || !e.currentTarget.querySelector('img')?.naturalWidth) return;
            const x=e.detail===0 ? .5 : (e.clientX-b.left)/b.width, y=e.detail===0 ? .5 : (e.clientY-b.top)/b.height;
            if(x>=0&&x<=1&&y>=0&&y<=1) add({imageId:r.id,x,y});
          }}><img src={src} alt={r.name} /></button>
          : <a href={src} target="_blank" rel="noopener noreferrer"><img src={src} alt={r.name}/></a>}
        {pins.map((p,i)=>p.imageId===r.id&&<span key={i} className="dr-pin-dot" style={{left:p.x*100+'%',top:p.y*100+'%'}}>{i+1}</span>)}
      </div>
      <figcaption><a href={src} target="_blank" rel="noopener noreferrer">{r.name} ↗</a></figcaption>
    </figure>;
  })}</div>;
}
