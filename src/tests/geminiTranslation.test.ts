import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {translateWithGemini} from '@lib/geminiTranslation';

const key = 'GEMINI_API_KEY';
const reply = (text: string) => Response.json({
  candidates: [{finishReason: 'STOP', content: {parts: [{text}]}}]
});

beforeEach(() => localStorage.setItem(key, 'test-key'));
afterEach(() => {
  localStorage.removeItem(key);
  vi.unstubAllGlobals();
});

test('translates several messages per request without moving empty slots', async() => {
  const fetchMock = vi.fn(async(_url: string, _init: RequestInit) => reply('["一","二"]'));
  vi.stubGlobal('fetch', fetchMock);

  await expect(translateWithGemini({lang: 'zh', texts: ['one', '', 'two']})).resolves.toEqual(['一', null, '二']);
  expect(fetchMock).toHaveBeenCalledOnce();
  const [url, request] = fetchMock.mock.calls[0];
  expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  const body = JSON.parse(String(request.body));
  expect(body.generationConfig).toMatchObject({
    thinkingConfig: {thinkingLevel: 'MINIMAL'},
    responseMimeType: 'application/json',
    responseJsonSchema: {type: 'array', minItems: 2, maxItems: 2}
  });
  expect(JSON.parse(body.contents[0].parts[0].text)).toEqual({targetLanguage: 'zh', messages: ['one', 'two']});
});

test('starts queued requests as soon as a slot frees without waiting for slow requests', async() => {
  const replies: Array<(response: Response) => void> = [];
  const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { replies.push(resolve); }));
  vi.stubGlobal('fetch', fetchMock);
  const jobs = Array.from({length: 5}, (_, index) => translateWithGemini({lang: 'en', texts: [String(index)]}));
  expect(fetchMock).toHaveBeenCalledTimes(4);

  replies[1](reply('fast'));
  await expect(jobs[1]).resolves.toEqual(['fast']);
  expect(fetchMock).toHaveBeenCalledTimes(5);
  replies[4](reply('later'));
  await expect(jobs[4]).resolves.toEqual(['later']);

  [0, 2, 3].forEach((index) => replies[index](reply('rest')));
  await Promise.all(jobs);
});
