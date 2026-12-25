import { ConfigService } from '@nestjs/config';
import { AiProxyService } from './ai-proxy.service';

function wav() {
  const b = Buffer.alloc(44 + 6400);
  b.write('RIFF', 0);
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(b.length - 44, 40);
  return b;
}

const valid = {
  locale: 'zh-CN',
  status: 'completed',
  assessable: true,
  scores: {
    overall: 74.3,
    pronunciation: 74.6,
    initial: 74.3,
    final: 93.2,
    tone: 94,
    fluency: null,
    integrity: 100,
  },
  words: [
    {
      word: '你',
      pinyin: 'ni3',
      score: 65.6,
      decision: 'uncertain',
      phones: [
        {
          dimension: 'tone',
          expected: 3,
          heard: 2,
          score: 92.8,
          decision: 'no_correction',
        },
      ],
    },
    { word: '好', pinyin: 'hao3', score: 83, decision: 'no_correction' },
  ],
};

function assess(
  key = 'tp_live_fixture',
  buffer = wav(),
  text = '你好',
  id = 41,
) {
  const service = new AiProxyService(
    new ConfigService({
      TONEPERFECT_API_KEY: key,
      AZURE_SPEECH_KEY: 'fixture-azure',
      AZURE_SPEECH_REGION: 'southeastasia',
    }),
  );
  return service.evaluatePronunciation(
    { buffer } as Express.Multer.File,
    text,
    id,
  );
}

describe('Mandarin speech provider', () => {
  const request = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();
  beforeEach(() => {
    request
      .mockReset()
      .mockImplementation(() => Promise.resolve(Response.json(valid)));
    jest.spyOn(globalThis, 'fetch').mockImplementation(request);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should forward WAV and the prompt to TonePerfect with no Azure key or transcript substitution', async () => {
    const answer = await assess();
    expect(answer).toMatchObject({
      provider: 'toneperfect',
      score: 74.3,
      accuracyScore: 74.6,
      fluencyScore: null,
      completenessScore: 100,
      toneScore: 94,
      recognizedText: null,
    });
    expect(answer.words[0]).toMatchObject({
      word: '你',
      pinyin: 'ni3',
      toneScore: 92.8,
      errorType: 'Uncertain',
    });
    expect(answer.words[1].errorType).toBe('None');
    const [url, init] = request.mock.calls[0];
    expect(url).toBe('https://api.toneperfect.app/v1/assess');
    expect(init?.headers).toMatchObject({
      Authorization: 'Bearer tp_live_fixture',
    });
    expect(init?.headers).not.toHaveProperty('Ocp-Apim-Subscription-Key');
    const form = init?.body as FormData;
    expect(form.get('language')).toBe('zh-CN');
    expect(form.get('text')).toBe('你好');
    expect(
      Buffer.from(await (form.get('audio') as Blob).arrayBuffer()),
    ).toEqual(wav());
  });

  it('should scope the same retry key to the user, recording and text', async () => {
    const next = wav();
    next[51] = 1;
    await assess();
    await assess();
    await assess(undefined, next);
    await assess(undefined, undefined, '您好');
    await assess(undefined, undefined, undefined, 42);
    const ids = request.mock.calls.map(([, opt]) =>
      new Headers(opt?.headers).get('Idempotency-Key'),
    );
    expect(ids[0]).toBeTruthy();
    expect(ids[0]).toBe(ids[1]);
    expect(new Set(ids).size).toBe(4);
  });

  it('should accept partial grades, distinguishing omissions, zero and ungraded characters', async () => {
    request.mockResolvedValueOnce(
      Response.json({
        ...valid,
        status: 'partial',
        words: [
          { word: '你', score: 0, omitted: true, decision: 'review' },
          { word: '好', score: null, decision: 'unassessable' },
        ],
      }),
    );
    expect((await assess()).words).toMatchObject([
      { accuracyScore: 0, errorType: 'Omission' },
      { accuracyScore: null, errorType: 'Unassessed' },
    ]);
  });

  it.each([
    { key: 'tp_test_fixture', buffer: wav(), text: '你好', status: 503 },
    { key: 'wrong-provider', buffer: wav(), text: '你好', status: 503 },
    {
      key: 'tp_live_fixture',
      buffer: Buffer.from('not audio'),
      text: '你好',
      status: 400,
    },
    {
      key: 'tp_live_fixture',
      buffer: wav(),
      text: '你'.repeat(601),
      status: 400,
    },
  ])(
    'rejects invalid inputs before calling the network ($status)',
    async ({ key, buffer, text, status }) => {
      await expect(assess(key, buffer, text)).rejects.toMatchObject({ status });
      expect(request).not.toHaveBeenCalled();
    },
  );

  it.each([
    [401, 503],
    [402, 503],
    [403, 503],
    [409, 503],
    [422, 400],
    [429, 503],
    [502, 502],
    [504, 504],
  ])(
    'handles provider %d without replaying or changing authentication',
    async (status, expected) => {
      request.mockResolvedValueOnce(
        Response.json(
          { error: { code: 'request_pending', message: 'private' } },
          { status },
        ),
      );
      await expect(assess()).rejects.toMatchObject({
        status: expected,
        message: expect.not.stringContaining('private'),
      });
      expect(request).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    [{ ...valid, test: true }, 502],
    [{ ...valid, locale: 'en-US' }, 502],
    [{ ...valid, assessable: false }, 400],
    [{ ...valid, scores: { overall: 101 } }, 502],
    [{ ...valid, words: [{ word: '你', score: null }] }, 502],
  ] as const)(
    'refuses synthetic or unusable scores %#',
    async (payload, status) => {
      request.mockResolvedValueOnce(Response.json(payload));
      await expect(assess()).rejects.toMatchObject({ status });
    },
  );
  it('should keep the original Azure path when TonePerfect is not configured', async () => {
    request.mockResolvedValueOnce(
      Response.json({
        RecognitionStatus: 'Success',
        DisplayText: '你好',
        NBest: [
          {
            PronScore: 85,
            AccuracyScore: 90,
            FluencyScore: 84,
            CompletenessScore: 100,
            Words: [{ Word: '你好', AccuracyScore: 90, ErrorType: 'None' }],
          },
        ],
      }),
    );
    await expect(assess('')).resolves.toMatchObject({
      provider: 'azure-speech',
      score: 85,
    });
    expect(String(request.mock.calls[0][0])).toContain(
      'southeastasia.stt.speech.microsoft.com',
    );
  });
});
