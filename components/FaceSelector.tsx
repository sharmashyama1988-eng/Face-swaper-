import React, { useRef, useEffect, useState } from 'react';
import { FaceBox, MediaType } from '../types';

interface FaceSelectorProps {
  imageSrc: string;
  faces: FaceBox[];
  onSelectFace: (face: FaceBox) => void;
  selectedFace: FaceBox | null;
  mediaType: MediaType;
}

export const FaceSelector: React.FC<FaceSelectorProps> = ({ 
  imageSrc, 
  faces, 
  onSelectFace, 
  selectedFace,
  mediaType
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [imgDimensions, setImgDimensions] = useState({ w: 0, h: 0 });

  const onImgLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { width, height } = e.currentTarget.getBoundingClientRect();
    setImgDimensions({ w: width, h: height });
  };

  useEffect(() => {
     const handleResize = () => {
         if (containerRef.current) {
             const img = containerRef.current.querySelector('img');
             if(img) {
                 const { width, height } = img.getBoundingClientRect();
                 setImgDimensions({ w: width, h: height });
             }
         }
     };
     window.addEventListener('resize', handleResize);
     return () => window.removeEventListener('resize', handleResize);
  }, []);

  // --- VIDEO MODE: SLIDER (SLIDEBAR) ---
  if (mediaType === MediaType.VIDEO) {
    return (
      <div className="w-full">
         <div className="relative mb-4 rounded-xl overflow-hidden shadow-lg border border-gray-700 bg-black">
             {/* Show just the poster/first frame here */}
             <img src={imageSrc} alt="Preview" className="w-full h-64 object-contain opacity-50" />
             <div className="absolute inset-0 flex items-center justify-center">
                <p className="text-white font-bold text-lg drop-shadow-md">Select a face below to swap across the video</p>
             </div>
         </div>

         {/* The Slidebar */}
         <div className="flex overflow-x-auto gap-4 p-4 pb-6 snap-x">
             {faces.map((face, index) => (
                <button
                    key={`${face.id}-${index}`}
                    onClick={() => onSelectFace(face)}
                    className={`flex-shrink-0 relative group rounded-xl overflow-hidden transition-all duration-300 snap-center ${
                       selectedFace?.id === face.id && selectedFace?.timestamp === face.timestamp
                       ? 'ring-4 ring-primary scale-105 shadow-[0_0_20px_rgba(99,102,241,0.6)]' 
                       : 'ring-1 ring-gray-600 hover:ring-gray-400 opacity-80 hover:opacity-100'
                    }`}
                >
                    <div className="w-24 h-24 sm:w-32 sm:h-32 bg-gray-800">
                        {face.faceImageUrl ? (
                            <img src={face.faceImageUrl} alt="Detected Face" className="w-full h-full object-cover" />
                        ) : (
                            <div className="flex items-center justify-center h-full text-xs">No Image</div>
                        )}
                    </div>
                    {/* Timestamp Badge */}
                    {face.timestamp !== undefined && (
                        <div className="absolute bottom-0 inset-x-0 bg-black/70 text-white text-[10px] py-1 text-center">
                            {new Date(face.timestamp * 1000).toISOString().substr(14, 5)}
                        </div>
                    )}
                </button>
             ))}
         </div>
      </div>
    );
  }

  // --- PHOTO MODE: OVERLAY ---
  return (
    <div className="relative inline-block w-full max-w-lg mx-auto overflow-hidden rounded-xl shadow-2xl" ref={containerRef}>
      <img 
        src={imageSrc} 
        alt="Target" 
        className="w-full h-auto block"
        onLoad={onImgLoad}
      />
      
      <div className="absolute inset-0 bg-black/10">
        {faces.map((face) => {
          const top = face.ymin / 10;
          const left = face.xmin / 10;
          const width = (face.xmax - face.xmin) / 10;
          const height = (face.ymax - face.ymin) / 10;
          const isSelected = selectedFace?.id === face.id;

          return (
            <button
              key={face.id}
              onClick={() => onSelectFace(face)}
              style={{
                top: `${top}%`,
                left: `${left}%`,
                width: `${width}%`,
                height: `${height}%`,
              }}
              className={`absolute border-2 transition-all duration-300 rounded-lg group ${
                isSelected 
                  ? 'border-secondary bg-secondary/30 scale-105 z-20 shadow-[0_0_15px_rgba(168,85,247,0.5)]' 
                  : 'border-white/70 bg-white/10 hover:bg-white/20 z-10'
              }`}
            >
              {isSelected && (
                <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-secondary text-white text-xs px-2 py-1 rounded whitespace-nowrap">
                  Selected
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
