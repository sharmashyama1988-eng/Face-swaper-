import { GoogleGenAI, Type } from "@google/genai";
import { FaceBox } from '../types';
import { resizeImage } from '../utils/mediaUtils';

// Helper to convert base64 to clean string
const cleanBase64 = (dataUrl: string) => {
    if (dataUrl.includes(',')) {
        return dataUrl.split(',')[1];
    }
    return dataUrl;
};

export class GeminiService {
  private ai: GoogleGenAI;

  constructor() {
    const apiKey = process.env.API_KEY;
    if (!apiKey) {
      console.error("API Key missing");
    }
    this.ai = new GoogleGenAI({ apiKey: apiKey });
  }

  async detectFaces(imageBase64: string): Promise<FaceBox[]> {
    try {
      // Resize for detection to save bandwidth and avoid limits
      const resized = await resizeImage(imageBase64, 1024);

      const response = await this.ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'image/jpeg',
                data: cleanBase64(resized),
              },
            },
            {
              text: "Strictly identify all human faces in this image. Return a precise JSON array of bounding boxes. Each item MUST have: 'id' (unique string), 'ymin', 'xmin', 'ymax', 'xmax' (integers 0-1000), and a 'description'. Avoid false positives.",
            },
          ],
        },
        config: {
            responseMimeType: "application/json",
            responseSchema: {
                type: Type.ARRAY,
                items: {
                    type: Type.OBJECT,
                    properties: {
                        id: { type: Type.STRING },
                        ymin: { type: Type.NUMBER },
                        xmin: { type: Type.NUMBER },
                        ymax: { type: Type.NUMBER },
                        xmax: { type: Type.NUMBER },
                        description: { type: Type.STRING },
                    }
                }
            }
        }
      });

      const text = response.text;
      if (!text) return [];
      
      const boxes = JSON.parse(text) as FaceBox[];
      return boxes;
    } catch (error) {
      console.error("Face detection error:", error);
      return [];
    }
  }

  async swapFaces(
    targetImageBase64: string, 
    sourceFaceBase64: string, 
    targetFaceBox: FaceBox,
    isVideoMode: boolean
  ): Promise<string> {
    try {
      // 1. Resize inputs. 
      // OPTIMIZATION: Use 768px for video frames to significantly speed up processing (under 1 min target)
      // Use 1024px for single photos for maximum quality.
      const targetSize = isVideoMode ? 768 : 1024;
      const resizedTarget = await resizeImage(targetImageBase64, targetSize);
      const resizedSource = await resizeImage(sourceFaceBase64, 800);

      const parts: any[] = [
        {
          inlineData: {
            mimeType: 'image/jpeg',
            data: cleanBase64(resizedTarget), // The Frame
          },
        },
        {
          inlineData: {
             mimeType: 'image/jpeg',
             data: cleanBase64(resizedSource), // New Face
          }
        }
      ];

      let prompt = "";

      if (isVideoMode && targetFaceBox.faceImageUrl) {
        // VIDEO MODE: We provide the crop of the person we want to swap
        const resizedReference = await resizeImage(targetFaceBox.faceImageUrl, 512);
        
        parts.push({
             inlineData: {
                 mimeType: 'image/jpeg',
                 data: cleanBase64(resizedReference) // The person to find in this frame
             }
        });

        prompt = `I have provided 3 images. 
        Image 1: A video frame.
        Image 2: The 'New Face'.
        Image 3: The 'Reference Person' (a specific person appearing in the video).
        
        TASK: Locate the person in Image 1 (video frame) who visually matches the person in Image 3 (Reference Person).
        Replace their face with the face from Image 2 (New Face).
        
        CRITICAL: Maintain lighting, skin tone, and expression of the original frame. Output ONLY the modified Image 1.`;

      } else {
        // PHOTO MODE: Use coordinates
        prompt = `Replace the face located at roughly [y:${targetFaceBox.ymin}, x:${targetFaceBox.xmin}, y2:${targetFaceBox.ymax}, x2:${targetFaceBox.xmax}] (scale 0-1000) in the first image with the face from the second image.
        Blend the skin tones, lighting, and noise perfectly. Output ONLY the modified image.`;
      }

      const response = await this.ai.models.generateContent({
        model: 'gemini-2.5-flash-image', 
        contents: {
          parts: [
            ...parts,
            { text: prompt }
          ],
        },
      });

      const resParts = response.candidates?.[0]?.content?.parts;
      if (resParts) {
        for (const part of resParts) {
            if (part.inlineData && part.inlineData.data) {
                return `data:image/jpeg;base64,${part.inlineData.data}`;
            }
        }
      }
      
      throw new Error("No image generated");

    } catch (error) {
      console.error("Swap error:", error);
      throw error;
    }
  }
}