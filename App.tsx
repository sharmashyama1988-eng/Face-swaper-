import React, { useState } from 'react';
import { AppStep, MediaType, FaceBox, ProcessedResult } from './types';
import { ICONS } from './constants';
import { Button } from './components/Button';
import { FaceSelector } from './components/FaceSelector';
import { GeminiService } from './services/geminiService';
import { 
    fileToBase64, 
    extractFirstFrame, 
    extractFramesFromVideo, 
    createVideoFromFrames, 
    extractKeyframes, 
    cropFaceFromImage 
} from './utils/mediaUtils';

// Initialize Service
const gemini = new GeminiService();

function App() {
  // State
  const [currentStep, setCurrentStep] = useState<AppStep>(AppStep.UPLOAD);
  const [mediaType, setMediaType] = useState<MediaType>(MediaType.PHOTO);
  
  // Media Assets
  const [targetFile, setTargetFile] = useState<File | null>(null);
  const [targetPreview, setTargetPreview] = useState<string>(''); 
  const [sourceFaceFile, setSourceFaceFile] = useState<File | null>(null);
  const [sourceFacePreview, setSourceFacePreview] = useState<string>('');
  
  // Detection & Selection
  const [detectedFaces, setDetectedFaces] = useState<FaceBox[]>([]);
  const [selectedFace, setSelectedFace] = useState<FaceBox | null>(null);
  
  // Processing State
  const [result, setResult] = useState<ProcessedResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('');
  const [progress, setProgress] = useState(0); 
  const [error, setError] = useState<string | null>(null);

  // Handlers
  const handleTargetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setTargetFile(file);
    
    // Determine type
    const isVideo = file.type.startsWith('video/');
    setMediaType(isVideo ? MediaType.VIDEO : MediaType.PHOTO);

    setLoading(true);
    try {
      if (isVideo) {
        const frame = await extractFirstFrame(file);
        setTargetPreview(frame);
      } else {
        const b64 = await fileToBase64(file);
        setTargetPreview(b64);
      }
    } catch (err) {
      setError("Failed to load file.");
    } finally {
      setLoading(false);
    }
  };

  const handleSourceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSourceFaceFile(file);
    const b64 = await fileToBase64(file);
    setSourceFacePreview(b64);
  };

  const startDetection = async () => {
    if (!targetPreview || !sourceFacePreview) {
      setError("Please upload both files.");
      return;
    }
    
    setLoading(true);
    setLoadingMessage("Scanning media for faces...");
    setCurrentStep(AppStep.DETECTING);
    setError(null);
    setDetectedFaces([]);

    try {
      let facesToDisplay: FaceBox[] = [];

      if (mediaType === MediaType.VIDEO && targetFile) {
        setLoadingMessage("Scanning entire video for characters...");
        // 1. Extract 5 keyframes spread across the video
        const keyframes = await extractKeyframes(targetFile, 5); 
        
        // 2. Detect faces in each keyframe
        for (let i = 0; i < keyframes.length; i++) {
            setLoadingMessage(`Scanning video section ${i + 1}/${keyframes.length}...`);
            const kf = keyframes[i];
            const faces = await gemini.detectFaces(kf.data);
            
            // 3. Process each face found: Crop it and add timestamp
            for (const face of faces) {
                const croppedUrl = await cropFaceFromImage(kf.data, face);
                facesToDisplay.push({
                    ...face,
                    timestamp: kf.time,
                    faceImageUrl: croppedUrl
                });
            }
        }

      } else {
        // Photo Mode
        const faces = await gemini.detectFaces(targetPreview);
        facesToDisplay = faces;
      }

      if (facesToDisplay.length === 0) {
        setError("No faces detected. Try a different file.");
        setCurrentStep(AppStep.UPLOAD);
      } else {
        setDetectedFaces(facesToDisplay);
        setCurrentStep(AppStep.SELECT_FACE);
      }
    } catch (err) {
      setError("Failed to detect faces. Check API key.");
      setCurrentStep(AppStep.UPLOAD);
    } finally {
      setLoading(false);
      setLoadingMessage('');
    }
  };

  const performSwap = async () => {
    if (!selectedFace || !sourceFacePreview || !targetPreview) return;
    
    setLoading(true);
    setCurrentStep(AppStep.PROCESSING);
    setError(null);
    setProgress(0);

    try {
      if (mediaType === MediaType.VIDEO && targetFile) {
        setLoadingMessage("Initializing video engine...");
        // 1. Extract frames 
        // OPTIMIZATION: Set FPS to 4 for faster processing while maintaining flow
        const FPS = 4; 
        const frames = await extractFramesFromVideo(targetFile, FPS);
        
        const processedFrames: string[] = [];
        const totalFrames = frames.length;

        // OPTIMIZATION: Process in parallel batches of 3
        const BATCH_SIZE = 3;
        
        for (let i = 0; i < totalFrames; i += BATCH_SIZE) {
            const batch = frames.slice(i, i + BATCH_SIZE);
            setLoadingMessage(`Swapping: Frames ${i + 1}-${Math.min(i + BATCH_SIZE, totalFrames)} / ${totalFrames}`);
            
            const batchPromises = batch.map(async (frame, batchIdx) => {
                try {
                     return await gemini.swapFaces(frame, sourceFacePreview, selectedFace, true);
                } catch (e) {
                    console.warn(`Frame failed, using original`, e);
                    return frame; // Fallback to original
                }
            });

            // Wait for 3 frames to process at once
            const batchResults = await Promise.all(batchPromises);
            processedFrames.push(...batchResults);
            
            setProgress(Math.round(((i + batch.length) / totalFrames) * 100));
        }

        // 3. Assemble Video
        setLoadingMessage("Finalizing video...");
        const videoBlobUrl = await createVideoFromFrames(processedFrames, FPS);
        
        setResult({
          imageUrl: processedFrames[0], 
          videoUrl: videoBlobUrl
        });

      } else {
        // Photo Mode
        setLoadingMessage("Swapping faces...");
        setProgress(50);
        const swappedImage = await gemini.swapFaces(
          targetPreview,
          sourceFacePreview,
          selectedFace,
          false
        );
        setProgress(100);
        setResult({
          imageUrl: swappedImage,
        });
      }
      
      setCurrentStep(AppStep.RESULT);
    } catch (err) {
        setError("Process failed. The AI might be busy.");
        setCurrentStep(AppStep.SELECT_FACE);
    } finally {
      setLoading(false);
      setProgress(0);
    }
  };

  const resetApp = () => {
    setCurrentStep(AppStep.UPLOAD);
    setTargetFile(null);
    setTargetPreview('');
    setSourceFaceFile(null);
    setSourceFacePreview('');
    setDetectedFaces([]);
    setSelectedFace(null);
    setResult(null);
    setError(null);
  };

  // Helper for progress bar
  const renderProgressBar = (val: number) => (
    <div className="w-full bg-gray-700 rounded-full h-3 mb-4 overflow-hidden border border-gray-600">
      <div 
        className="bg-gradient-to-r from-primary to-secondary h-full rounded-full transition-all duration-300 shadow-[0_0_10px_rgba(99,102,241,0.5)]" 
        style={{ width: `${val}%` }}
      ></div>
    </div>
  );

  return (
    <div className="min-h-screen bg-dark text-gray-100 pb-20 font-sans">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-surface/80 backdrop-blur-md border-b border-gray-700">
        <div className="max-w-screen-xl mx-auto px-4 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary to-secondary flex items-center justify-center shadow-lg shadow-primary/20">
                    <ICONS.Sparkles />
                </div>
                <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-400">
                    FunSwap <span className="text-primary font-black">Pro</span>
                </h1>
            </div>
            {currentStep !== AppStep.UPLOAD && (
                <button onClick={resetApp} className="text-sm text-gray-400 hover:text-white transition-colors">
                    Start Over
                </button>
            )}
        </div>
      </header>

      <main className="max-w-screen-md mx-auto px-4 py-8">
        
        {/* Error Banner */}
        {error && (
            <div className="mb-6 p-4 bg-red-900/40 border border-red-500/30 rounded-xl flex items-center gap-3 animate-fade-in backdrop-blur-sm">
                <div className="text-red-400"><ICONS.Close /></div>
                <p className="text-sm font-medium text-red-100">{error}</p>
                <button onClick={() => setError(null)} className="ml-auto text-red-200 hover:text-white">Dismiss</button>
            </div>
        )}

        {/* Step 1: Upload */}
        {currentStep === AppStep.UPLOAD && (
          <div className="space-y-8 animate-fade-in">
             <div className="text-center space-y-3">
                <h2 className="text-3xl font-bold text-white tracking-tight">AI Face Swapper</h2>
                <p className="text-gray-400 max-w-md mx-auto">Upload a video or photo, select the target face, and let our AI seamlessly swap it with another.</p>
             </div>

             <div className="grid gap-6 md:grid-cols-2">
                {/* Target Upload */}
                <div className={`relative group p-6 rounded-2xl border-2 border-dashed transition-all duration-300 ${targetPreview ? 'border-primary bg-primary/10' : 'border-gray-600 hover:border-gray-500 bg-surface hover:bg-surface/80'}`}>
                    <input 
                        type="file" 
                        accept="image/*,video/*"
                        onChange={handleTargetUpload}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                    />
                    <div className="flex flex-col items-center text-center space-y-4">
                        {targetPreview ? (
                             <img src={targetPreview} className="h-40 w-full object-cover rounded-lg shadow-lg" alt="Target Preview" />
                        ) : (
                            <div className="h-40 w-full flex items-center justify-center bg-dark/30 rounded-lg group-hover:scale-105 transition-transform duration-300">
                                <ICONS.Video />
                            </div>
                        )}
                        <div>
                            <p className="font-semibold text-white">1. Target Media</p>
                            <p className="text-xs text-gray-400">Video or Photo with faces</p>
                        </div>
                    </div>
                </div>

                 {/* Source Upload */}
                 <div className={`relative group p-6 rounded-2xl border-2 border-dashed transition-all duration-300 ${sourceFacePreview ? 'border-secondary bg-secondary/10' : 'border-gray-600 hover:border-gray-500 bg-surface hover:bg-surface/80'}`}>
                    <input 
                        type="file" 
                        accept="image/*"
                        onChange={handleSourceUpload}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                    />
                    <div className="flex flex-col items-center text-center space-y-4">
                         {sourceFacePreview ? (
                             <img src={sourceFacePreview} className="h-40 w-40 object-cover rounded-full shadow-lg border-4 border-secondary/20" alt="Source Preview" />
                        ) : (
                            <div className="h-40 w-40 flex items-center justify-center bg-dark/30 rounded-full group-hover:scale-105 transition-transform duration-300">
                                <ICONS.Photo />
                            </div>
                        )}
                        <div>
                            <p className="font-semibold text-white">2. Source Face</p>
                            <p className="text-xs text-gray-400">The face to insert</p>
                        </div>
                    </div>
                </div>
             </div>

             <Button 
                onClick={startDetection} 
                fullWidth 
                disabled={!targetPreview || !sourceFacePreview || loading}
                loading={loading}
                className="py-4 text-lg shadow-xl shadow-primary/10"
             >
                Start Scanning
             </Button>
          </div>
        )}

        {/* Step 2: Detect Loading (Visual Feedback) */}
        {currentStep === AppStep.DETECTING && (
            <div className="flex flex-col items-center justify-center h-80 space-y-8 relative overflow-hidden rounded-2xl bg-black">
                {/* Background Image with Blur */}
                <div className="absolute inset-0 opacity-30 blur-sm">
                    <img src={targetPreview} className="w-full h-full object-cover" />
                </div>
                
                {/* Scanning Overlay */}
                <div className="absolute inset-0 bg-gradient-to-b from-transparent via-primary/20 to-transparent animate-scan" style={{ height: '50%', top: '-50%', animation: 'scan 2s linear infinite' }}></div>
                <style>{`
                    @keyframes scan {
                        0% { top: -50%; }
                        100% { top: 150%; }
                    }
                `}</style>

                <div className="relative z-10 flex flex-col items-center">
                    <div className="w-20 h-20 border-4 border-primary/50 border-t-white rounded-full animate-spin mb-6 shadow-[0_0_30px_rgba(99,102,241,0.6)]"></div>
                    <h3 className="text-2xl font-bold text-white drop-shadow-md">Analyzing Video...</h3>
                    <p className="text-gray-300 animate-pulse">{loadingMessage}</p>
                </div>
            </div>
        )}

        {/* Step 3: Select Face */}
        {currentStep === AppStep.SELECT_FACE && (
            <div className="space-y-6 animate-fade-in">
                 <div className="text-center">
                    <h2 className="text-2xl font-bold">Select Target Person</h2>
                    <p className="text-gray-400">
                        {mediaType === MediaType.VIDEO 
                            ? 'Scroll the slider below and pick the person you want to swap throughout the video.'
                            : 'Tap the face you want to replace in the photo.'
                        }
                    </p>
                 </div>

                 <div className="bg-surface p-2 rounded-2xl border border-gray-700 shadow-2xl">
                     <FaceSelector 
                        imageSrc={targetPreview}
                        faces={detectedFaces}
                        selectedFace={selectedFace}
                        onSelectFace={setSelectedFace}
                        mediaType={mediaType}
                     />
                 </div>

                 {selectedFace && (
                    <div className="fixed bottom-0 left-0 right-0 p-6 bg-surface/90 backdrop-blur-md border-t border-gray-700 z-50">
                        <div className="max-w-md mx-auto animate-slide-up">
                            <Button onClick={performSwap} fullWidth className="shadow-2xl shadow-primary/30">
                                Swap Face {mediaType === MediaType.VIDEO ? '(Process Entire Video)' : ''}
                            </Button>
                        </div>
                    </div>
                 )}
            </div>
        )}

        {/* Step 4: Processing (With Progress) */}
        {currentStep === AppStep.PROCESSING && (
            <div className="flex flex-col items-center justify-center min-h-[400px] space-y-8 text-center px-6">
                <div className="relative w-32 h-32">
                   <div className="absolute inset-0 bg-primary/20 rounded-full animate-ping duration-[2s]"></div>
                   <div className="absolute inset-0 border-4 border-t-primary border-r-secondary border-b-primary border-l-secondary rounded-full animate-spin"></div>
                   <div className="absolute inset-2 bg-surface rounded-full flex items-center justify-center z-10">
                        <span className="text-2xl font-bold font-mono">{progress}%</span>
                   </div>
                </div>
                <div className="w-full max-w-md space-y-2">
                    <h3 className="text-xl font-bold text-white">Magic in progress...</h3>
                    <p className="text-gray-400 text-sm">{loadingMessage}</p>
                    {renderProgressBar(progress)}
                    {mediaType === MediaType.VIDEO && (
                        <p className="text-xs text-gray-500">Processing multiple frames at once for speed.</p>
                    )}
                </div>
            </div>
        )}

        {/* Step 5: Result */}
        {currentStep === AppStep.RESULT && result && (
            <div className="space-y-8 animate-fade-in">
                <div className="text-center">
                    <h2 className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-green-400 to-emerald-600 mb-2">
                        Swap Complete!
                    </h2>
                    <p className="text-gray-400">Your AI-generated content is ready.</p>
                </div>

                <div className="bg-black rounded-2xl overflow-hidden shadow-2xl border border-gray-700 ring-1 ring-white/10">
                    {mediaType === MediaType.VIDEO && result.videoUrl ? (
                         <video 
                            src={result.videoUrl} 
                            controls 
                            autoPlay 
                            loop 
                            className="w-full h-auto max-h-[70vh] mx-auto"
                         />
                    ) : (
                        <img src={result.imageUrl} alt="Result" className="w-full h-auto" />
                    )}
                </div>

                <div className="grid grid-cols-2 gap-4">
                     <Button variant="secondary" onClick={resetApp}>
                        Create New
                     </Button>
                     <a 
                        href={result.videoUrl || result.imageUrl} 
                        download={`funswap-${Date.now()}.${mediaType === MediaType.VIDEO ? 'webm' : 'jpg'}`}
                        className="flex-1"
                    >
                         <Button fullWidth className="bg-gradient-to-r from-emerald-500 to-teal-600 hover:shadow-emerald-500/25">
                            Download {mediaType === MediaType.VIDEO ? 'Video' : 'Photo'}
                         </Button>
                     </a>
                </div>
            </div>
        )}

      </main>
    </div>
  );
}

export default App;
