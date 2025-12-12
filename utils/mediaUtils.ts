export const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

export const resizeImage = (base64Str: string, maxWidth: number = 800): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      
      if (width > maxWidth) {
        height = Math.round(height * (maxWidth / width));
        width = maxWidth;
      }
      
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          // Use slightly lower quality to ensure small payload
          resolve(canvas.toDataURL('image/jpeg', 0.8));
      } else {
          resolve(base64Str);
      }
    };
    img.src = base64Str;
  });
};

export const extractFirstFrame = (videoFile: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.src = URL.createObjectURL(videoFile);
    video.muted = true;
    video.playsInline = true;

    video.onloadedmetadata = () => {
       video.currentTime = 0.1; 
    };

    video.onseeked = () => {
      setTimeout(() => {
          try {
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
                resolve(dataUrl);
            } else {
                reject(new Error("Canvas context failed"));
            }
            URL.revokeObjectURL(video.src);
            video.remove();
          } catch (e) {
              reject(e);
          }
      }, 200);
    };

    video.onerror = (e) => reject(e);
    video.load();
  });
};

// Extract distinct keyframes spread across the video to find all characters
export const extractKeyframes = async (videoFile: File, count: number = 5): Promise<{ time: number, data: string }[]> => {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(videoFile);
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.playsInline = true;

    const keyframes: { time: number, data: string }[] = [];

    video.onloadedmetadata = async () => {
      const duration = video.duration;
      const interval = duration / (count + 1); // Spread frames evenly
      
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');

      if (!ctx) { 
        reject(new Error("Canvas failed")); 
        return; 
      }

      // Helper to capture a specific time
      const captureAt = async (time: number) => {
         return new Promise<void>((res) => {
            video.currentTime = time;
            video.onseeked = () => {
               ctx.drawImage(video, 0, 0);
               keyframes.push({
                 time: time,
                 data: canvas.toDataURL('image/jpeg', 0.7)
               });
               res();
            };
         });
      };

      try {
        for (let i = 1; i <= count; i++) {
            await captureAt(i * interval);
        }
        resolve(keyframes);
      } catch (e) {
        reject(e);
      } finally {
        URL.revokeObjectURL(url);
        video.remove();
      }
    };
    
    video.onerror = (e) => reject(e);
    video.load();
  });
};

// Crop a face from the main image based on bounding box
export const cropFaceFromImage = (base64Image: string, box: any): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      // Convert 0-1000 coords to pixels
      const x = (box.xmin / 1000) * img.width;
      const y = (box.ymin / 1000) * img.height;
      const w = ((box.xmax - box.xmin) / 1000) * img.width;
      const h = ((box.ymax - box.ymin) / 1000) * img.height;

      // Add a little padding to the crop
      const padding = w * 0.2;
      
      const sx = Math.max(0, x - padding);
      const sy = Math.max(0, y - padding);
      const sw = Math.min(img.width - sx, w + (padding * 2));
      const sh = Math.min(img.height - sy, h + (padding * 2));

      canvas.width = sw;
      canvas.height = sh;
      
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } else {
        resolve(base64Image); // Fallback
      }
    };
    img.src = base64Image;
  });
};

export const extractFramesFromVideo = async (videoFile: File, fps: number = 5): Promise<string[]> => {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(videoFile);
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = "anonymous";

    const frames: string[] = [];

    video.onloadedmetadata = async () => {
      const duration = video.duration;
      const interval = 1 / fps;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');

      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Canvas context failed"));
        return;
      }

      let currentTime = 0;

      const capture = async () => {
        if (currentTime > duration) {
          URL.revokeObjectURL(url);
          resolve(frames);
          return;
        }

        video.currentTime = currentTime;
        await new Promise(r => { video.onseeked = r; });
        
        ctx.drawImage(video, 0, 0);
        frames.push(canvas.toDataURL('image/jpeg', 0.8));
        
        currentTime += interval;
        capture();
      };

      capture();
    };

    video.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    
    video.load();
  });
};

export const createVideoFromFrames = (frames: string[], fps: number): Promise<string> => {
  return new Promise((resolve, reject) => {
    if (frames.length === 0) {
      reject(new Error("No frames to create video"));
      return;
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const img = new Image();

    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      
      const stream = canvas.captureStream(fps);
      const recorder = new MediaRecorder(stream, { 
        mimeType: 'video/webm;codecs=vp9' 
      });
      
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/webm' });
        resolve(URL.createObjectURL(blob));
      };

      recorder.start();

      let frameIndex = 0;
      const drawFrame = () => {
        if (frameIndex >= frames.length) {
          recorder.stop();
          return;
        }

        const currentImg = new Image();
        currentImg.onload = () => {
          ctx!.drawImage(currentImg, 0, 0);
          frameIndex++;
          setTimeout(drawFrame, 1000 / fps);
        };
        currentImg.src = frames[frameIndex];
      };

      drawFrame();
    };
    
    img.src = frames[0];
  });
};