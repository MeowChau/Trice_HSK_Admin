import { createHash } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  type PronunciationAssessment,
  validateRecording,
} from './pronunciation';

const endpoint = 'https://api.toneperfect.app/v1/assess';
type Word = PronunciationAssessment['words'][number];

function invalid(): never {
  throw new BadGatewayException(
    'TonePerfect trả về kết quả chấm không hợp lệ.',
  );
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return invalid();
  return value as Record<string, unknown>;
}

function score(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 100
  )
    return invalid();
  return value;
}

function optionalScore(value: unknown) {
  return value == null ? null : score(value);
}

function readWord(raw: unknown): Word {
  const item = object(raw);
  if (
    typeof item.word !== 'string' ||
    !item.word.trim() ||
    item.word.length > 100
  )
    return invalid();
  const points = optionalScore(item.score);
  const decision = item.decision;
  if (
    decision != null &&
    decision !== 'review' &&
    decision !== 'uncertain' &&
    decision !== 'no_correction' &&
    decision !== 'unassessable'
  )
    return invalid();
  // Mandarin tone sandhi can change the heard tone. Trust the engine's decision.
  const tone = Array.isArray(item.phones)
    ? item.phones.map(object).find((phone) => phone.dimension === 'tone')
    : undefined;
  const errorType =
    item.omitted === true
      ? 'Omission'
      : points === null || decision === 'unassessable'
        ? 'Unassessed'
        : decision === 'review'
          ? 'Mispronunciation'
          : decision === 'uncertain'
            ? 'Uncertain'
            : 'None';
  return {
    word: item.word.trim(),
    accuracyScore: points,
    errorType,
    ...(decision ? { decision } : {}),
    ...(typeof item.pinyin === 'string' && item.pinyin.length <= 40
      ? { pinyin: item.pinyin }
      : {}),
    toneScore: optionalScore(tone?.score),
  };
}

function parseAssessment(raw: unknown): PronunciationAssessment {
  const data = object(raw);
  if (data.test === true) return invalid();
  if (data.assessable === false || data.status === 'unassessable') {
    throw new BadRequestException(
      'Chưa chấm được bản ghi. Hãy đọc rõ cả câu và ghi âm lại ở nơi yên tĩnh.',
    );
  }
  if (
    data.assessable !== true ||
    data.locale !== 'zh-CN' ||
    !['completed', 'partial'].includes(String(data.status)) ||
    !Array.isArray(data.words) ||
    !data.words.length ||
    data.words.length > 5000
  )
    return invalid();
  const scores = object(data.scores);
  const words = data.words.map(readWord);
  if (!words.some((w) => w.accuracyScore !== null)) return invalid();
  const notes: string[] = [];
  for (const [type, message] of [
    ['Omission', 'Đọc thiếu'],
    ['Mispronunciation', 'Nên luyện lại'],
    ['Uncertain', 'Thử đọc rõ hơn'],
    ['Unassessed', 'Chưa đủ dữ liệu để chấm'],
  ]) {
    const chars = words.filter((w) => w.errorType === type).map((w) => w.word);
    if (chars.length)
      notes.push(
        message + ' ' + [...new Set(chars)].slice(0, 5).join(', ') + '.',
      );
  }
  return {
    provider: 'toneperfect',
    locale: 'zh-CN',
    score: score(scores.overall),
    accuracyScore: optionalScore(scores.pronunciation),
    fluencyScore: optionalScore(scores.fluency),
    completenessScore: optionalScore(scores.integrity),
    toneScore: optionalScore(scores.tone),
    initialScore: optionalScore(scores.initial),
    finalScore: optionalScore(scores.final),
    // Words are aligned to the prompt, not a transcript.
    recognizedText: null,
    feedback: notes.join(' ') || 'Hãy nghe lại bản ghi và so sánh với câu mẫu.',
    words,
  };
}

function providerError(status: number, code: unknown): never {
  // Keep upstream authentication failures separate from the learner's session.
  if (status === 401 || status === 403)
    throw new ServiceUnavailableException(
      'TonePerfect chưa xác thực được. Cần kiểm tra khóa Live ở máy chủ.',
    );
  if (status === 402)
    throw new ServiceUnavailableException(
      'TonePerfect đã hết lượt chấm hoặc tài khoản chưa đủ hạn mức.',
    );
  if (status === 429 && code === 'free_capacity')
    throw new ServiceUnavailableException(
      'TonePerfect đã hết hạn mức miễn phí chung hôm nay. Hãy thử lại vào ngày mai.',
    );
  if (status === 409 && code !== 'request_pending')
    throw new BadRequestException(
      'Mã lượt chấm không còn hợp lệ. Hãy ghi âm lại.',
    );
  if ([400, 413, 415, 422].includes(status))
    throw new BadRequestException(
      code === 'invalid_reference' || code === 'invalid_assessment'
        ? 'TonePerfect chưa chấm được câu mẫu này. Hãy kiểm tra nội dung tiếng Trung.'
        : 'Bản ghi chưa phù hợp. Hãy ghi âm lại và đọc rõ câu mẫu.',
    );
  if ([409, 429, 503].includes(status))
    throw new ServiceUnavailableException(
      'TonePerfect đang bận hoặc đang xử lý bản ghi. Hãy thử chấm lại sau ít giây.',
    );
  if (status === 408 || status === 504) throw timeout();
  throw new BadGatewayException(
    'TonePerfect chưa xử lý được bản ghi. Hãy thử chấm lại.',
  );
}

function timeout() {
  return new GatewayTimeoutException(
    'TonePerfect phản hồi chậm. Hãy thử chấm lại bản ghi này.',
  );
}

export async function assessTonePerfect(
  audio: Buffer,
  text: string,
  key: string,
  userId?: number,
): Promise<PronunciationAssessment> {
  if (!key.startsWith('tp_live_') || /\s/.test(key)) {
    throw new ServiceUnavailableException(
      'Cần khóa Live của TonePerfect để chấm bản ghi thật.',
    );
  }
  validateRecording(audio);
  if (!text.trim() || Array.from(text).length > 600) {
    throw new BadRequestException(
      'Câu mẫu TonePerfect cần từ 1 đến 600 ký tự.',
    );
  }
  const form = new FormData();
  form.append(
    'audio',
    new Blob([new Uint8Array(audio)], { type: 'audio/wav' }),
    'recording.wav',
  );
  form.append('text', text);
  form.append('language', 'zh-CN');
  // A retry re-exports the same PCM bytes. Keep the key stable across requests
  // and API replicas without uploading an account identifier or storing audio.
  const requestKey = createHash('sha256')
    .update(JSON.stringify(['trice-zh-CN', userId, text]))
    .update(audio)
    .digest('hex');
  const signal = AbortSignal.timeout(35000);
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Idempotency-Key': requestKey,
      },
      body: form,
      redirect: 'error',
      signal,
    });
    data = await response.json().catch(() => null);
  } catch (err) {
    if (
      signal.aborted ||
      (err instanceof Error &&
        ['AbortError', 'TimeoutError'].includes(err.name))
    )
      throw timeout();
    throw new BadGatewayException(
      'Không kết nối được TonePerfect. Hãy thử chấm lại.',
    );
  }
  if (signal.aborted) throw timeout();
  if (!response.ok)
    providerError(
      response.status,
      (data as { error?: { code?: unknown } } | null)?.error?.code,
    );
  if (response.headers.get('X-TonePerfect-Test') === 'true') return invalid();
  return parseAssessment(data);
}
