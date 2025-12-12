export enum AppStep {
  UPLOAD = 'UPLOAD',
  DETECTING = 'DETECTING',
  SELECT_FACE = 'SELECT_FACE',
  PROCESSING = 'PROCESSING',
  RESULT = 'RESULT',
}

export enum MediaType {
  PHOTO = 'PHOTO',
  VIDEO = 'VIDEO',
}

export interface FaceBox {
  id: string;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  description?: string;
  timestamp?: number; // Time in seconds where this face was found
  faceImageUrl?: string; // Base64 crop of the face
}

export interface ProcessedResult {
  imageUrl: string;
  videoUrl?: string; 
}
