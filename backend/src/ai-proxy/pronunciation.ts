import { BadRequestException } from '@nestjs/common';

export interface PronunciationAssessment {
  provider: 'azure-speech' | 'toneperfect';
  locale: 'zh-CN';
  score: number;
  accuracyScore: number | null;
  fluencyScore: number | null;
  completenessScore: number | null;
  toneScore?: number | null;
  initialScore?: number | null;
  finalScore?: number | null;
  recognizedText: string | null;
  feedback: string;
  words: {
    word: string;
    accuracyScore: number | null;
    errorType: string;
    pinyin?: string;
    toneScore?: number | null;
    decision?: 'review' | 'uncertain' | 'no_correction' | 'unassessable';
    phonemes?: { phoneme: string; accuracyScore: number }[];
  }[];
}

// The app exports mono PCM16 WAV at 16 kHz, capped at 30 seconds.
// Validate the actual chunks rather than trusting the upload's MIME type.
export function validateRecording(audio: Buffer): void {
  const invalid = () => {
    throw new BadRequestException(
      'Bản ghi cần là WAV PCM 16-bit, mono, 16 kHz, dài tối đa 30 giây. Vui lòng ghi âm lại.',
    );
  };
  if (
    !Buffer.isBuffer(audio) ||
    audio.length < 44 ||
    audio.toString('ascii', 0, 4) !== 'RIFF' ||
    audio.toString('ascii', 8, 12) !== 'WAVE' ||
    audio.readUInt32LE(4) + 8 !== audio.length
  ) {
    return invalid();
  }
  let hasFormat = false;
  let dataSize = 0;
  let offset = 12;
  while (offset + 8 <= audio.length) {
    const name = audio.toString('ascii', offset, offset + 4);
    const size = audio.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > audio.length) return invalid();
    if (name === 'fmt ') {
      if (
        hasFormat ||
        size < 16 ||
        audio.readUInt16LE(start) !== 1 ||
        audio.readUInt16LE(start + 2) !== 1 ||
        audio.readUInt32LE(start + 4) !== 16000 ||
        audio.readUInt32LE(start + 8) !== 32000 ||
        audio.readUInt16LE(start + 12) !== 2 ||
        audio.readUInt16LE(start + 14) !== 16
      ) {
        return invalid();
      }
      hasFormat = true;
    } else if (name === 'data') {
      if (!hasFormat || dataSize || !size || size % 2) return invalid();
      dataSize = size;
    }
    offset = start + size + (size % 2);
  }
  if (
    !hasFormat ||
    !dataSize ||
    dataSize > 30 * 32000 ||
    offset !== audio.length
  ) {
    return invalid();
  }
}
