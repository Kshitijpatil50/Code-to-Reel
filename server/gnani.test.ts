import test from 'node:test';
import assert from 'node:assert/strict';
import { pcm16ToWav } from './audio.ts';
import {
  buildGnaniRequestBody,
  buildTtsCacheVoiceKey,
  getActiveTtsDescriptor,
  GnaniTtsError,
  redactGnaniSecrets,
  resolveGnaniConfig,
  resolveGnaniLanguage,
  resolveGnaniVoice,
  resolveTtsProvider,
  synthesizeGnaniSpeech,
} from './gnani.ts';

test('resolveTtsProvider prefers Gnani when GNANI_API_KEY is configured and namespaces cache keys', () => {
  const gnaniEnv = {
    GNANI_API_KEY: 'vach_test_secret_123456',
    GNANI_TTS_VOICE: 'Shivani',
    GNANI_TTS_LANGUAGE: 'en-IN',
  } as NodeJS.ProcessEnv;

  assert.equal(resolveTtsProvider(gnaniEnv), 'gnani');
  assert.equal(buildTtsCacheVoiceKey('gnani', gnaniEnv), 'gnani:timbre-v3.0:Shivani:en-IN');
  assert.deepEqual(getActiveTtsDescriptor(gnaniEnv), {
    provider: 'gnani',
    model: 'timbre-v3.0',
    voice: 'Shivani',
    voiceLabel: 'Shivani (Gnani)',
  });

  const geminiOnlyEnv = {
    GEMINI_API_KEY: 'gemini_placeholder',
  } as NodeJS.ProcessEnv;

  assert.equal(resolveTtsProvider(geminiOnlyEnv), 'gemini');
  assert.equal(buildTtsCacheVoiceKey('gemini', geminiOnlyEnv), 'Charon');
  assert.equal(resolveGnaniConfig(geminiOnlyEnv), null);

  assert.equal(resolveTtsProvider({} as NodeJS.ProcessEnv), null);
});

test('resolveGnaniVoice and resolveGnaniLanguage validate inputs against allowlist', () => {
  assert.equal(resolveGnaniVoice('Arko'), 'Arko');
  assert.equal(resolveGnaniVoice('Avinash'), 'Avinash');
  assert.equal(resolveGnaniVoice('InvalidVoice; drop'), 'Arko');
  assert.equal(resolveGnaniLanguage('hi-IN'), 'hi-IN');
  assert.equal(resolveGnaniLanguage('bad-locale'), 'en-IN');
});

test('redactGnaniSecrets strips vach_ tokens and exact configured keys', () => {
  const key = 'vach_super_secret_token_987654';
  const redacted = redactGnaniSecrets(`Upstream rejected ${key} and customSecretXYZ`, 'customSecretXYZ');
  assert.equal(redacted.includes(key), false);
  assert.equal(redacted.includes('customSecretXYZ'), false);
  assert.ok(redacted.includes('[redacted]'));
});

test('buildGnaniRequestBody validates empty/oversized input and sets audio_config', () => {
  const payload = buildGnaniRequestBody('  Hello from Code to Reel.  ', {
    model: 'timbre-v3.0',
    voice: 'Arko',
    language: 'en-IN',
    sampleRate: 24000,
  });

  assert.deepEqual(payload, {
    text: 'Hello from Code to Reel.',
    voice: 'Arko',
    model: 'timbre-v3.0',
    language: 'en-IN',
    audio_config: {
      sample_rate: 24000,
      container: 'wav',
      encoding: 'linear_pcm',
    },
  });

  assert.throws(
    () =>
      buildGnaniRequestBody('   ', {
        model: 'timbre-v3.0',
        voice: 'Arko',
        language: 'en-IN',
        sampleRate: 24000,
      }),
    GnaniTtsError,
  );
});

test('synthesizeGnaniSpeech sends X-API-Key-ID header and parses raw binary WAV responses', async () => {
  const pcm = Buffer.alloc(24000 * 2); // 1 second of 24kHz mono PCM16
  const wavBytes = pcm16ToWav(pcm, 24000, 1);

  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
    capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    return new Response(new Uint8Array(wavBytes), {
      status: 200,
      headers: { 'Content-Type': 'audio/wav' },
    });
  }) as typeof fetch;

  const clip = await synthesizeGnaniSpeech(
    {
      sceneId: 's1',
      text: 'This repository is tiny and deliberate.',
      config: {
        endpoint: 'https://api.vachana.ai/api/v1/tts/inference',
        apiKey: 'vach_mock_key_123456',
        model: 'timbre-v3.0',
        voice: 'Arko',
        language: 'en-IN',
        sampleRate: 24000,
      },
    },
    mockFetch,
  );

  assert.equal(capturedUrl, 'https://api.vachana.ai/api/v1/tts/inference');
  assert.equal(capturedHeaders['X-API-Key-ID'], 'vach_mock_key_123456');
  assert.equal(capturedHeaders['Content-Type'], 'application/json');
  assert.equal(capturedBody.voice, 'Arko');
  assert.equal(capturedBody.model, 'timbre-v3.0');
  assert.equal(clip.sceneId, 's1');
  assert.equal(clip.mimeType, 'audio/wav');
  assert.equal(clip.durationSeconds, 1);
  assert.ok(clip.audioBase64 && clip.audioBase64.length > 0);
});

test('synthesizeGnaniSpeech handles JSON base64 responses and redacts auth error secrets', async () => {
  const pcm = Buffer.alloc(12000 * 2); // 0.5 second at 24kHz
  const wavBytes = pcm16ToWav(pcm, 24000, 1);

  const jsonFetch = (async () =>
    new Response(JSON.stringify({ audio: wavBytes.toString('base64'), mime_type: 'audio/wav' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  const clip = await synthesizeGnaniSpeech(
    {
      sceneId: 's2',
      text: 'Checking JSON fallback.',
      config: {
        endpoint: 'https://api.vachana.ai/api/v1/tts/inference',
        apiKey: 'vach_mock_key_123456',
        model: 'timbre-v3.0',
        voice: 'Avinash',
        language: 'en-IN',
        sampleRate: 24000,
      },
    },
    jsonFetch,
  );

  assert.equal(clip.durationSeconds, 0.5);
  assert.equal(clip.mimeType, 'audio/wav');

  const failingKey = 'vach_secret_value_abcdef';
  const errFetch = (async () =>
    new Response(`Unauthorized key: ${failingKey}`, { status: 401 })) as typeof fetch;

  await assert.rejects(
    () =>
      synthesizeGnaniSpeech(
        {
          sceneId: 's3',
          text: 'Auth failure test.',
          config: {
            endpoint: 'https://api.vachana.ai/api/v1/tts/inference',
            apiKey: failingKey,
            model: 'timbre-v3.0',
            voice: 'Arko',
            language: 'en-IN',
            sampleRate: 24000,
          },
        },
        errFetch,
      ),
    (err: unknown) => {
      assert.ok(err instanceof GnaniTtsError);
      assert.equal(err.status, 401);
      assert.equal(err.message.includes(failingKey), false);
      assert.ok(err.message.includes('[redacted]'));
      return true;
    },
  );
});
