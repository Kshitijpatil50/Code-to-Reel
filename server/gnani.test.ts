import test from 'node:test';
import assert from 'node:assert/strict';
import { pcm16ToWav } from './audio.ts';
import {
  buildGnaniRequestBody,
  buildTtsCacheVoiceKey,
  generateGnaniChatJson,
  getActiveTextDescriptor,
  getActiveTtsDescriptor,
  GnaniApiError,
  GnaniTtsError,
  isGnaniAuthError,
  isGnaniChatUpstreamBlocked,
  isGnaniUpstreamBlockedError,
  redactGnaniSecrets,
  resetGnaniChatUpstreamBlock,
  resolveGnaniConfig,
  resolveGnaniLanguage,
  resolveGnaniTextModel,
  resolveGnaniVoice,
  resolveTextProvider,
  resolveTtsProvider,
  synthesizeGnaniSpeech,
} from './gnani.ts';

test('resolveTtsProvider prefers Gnani when GNANI_API_KEY is configured and namespaces cache keys', () => {
  const gnaniEnv = {
    GNANI_API_KEY: 'vach_test_secret_123456',
    GNANI_TTS_VOICE: 'Arko',
    GNANI_TTS_MODEL: 'timbre-v2.5',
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
  const runtimeCfg = resolveGnaniConfig(gnaniEnv);
  assert.ok(runtimeCfg);
  assert.equal(runtimeCfg.model, 'timbre-v3.0');
  assert.equal(runtimeCfg.voice, 'Shivani');

  const geminiOnlyEnv = {
    GEMINI_API_KEY: 'gemini_placeholder',
  } as NodeJS.ProcessEnv;

  assert.equal(resolveTtsProvider(geminiOnlyEnv), 'gemini');
  assert.equal(buildTtsCacheVoiceKey('gemini', geminiOnlyEnv), 'Charon');
  assert.equal(resolveGnaniConfig(geminiOnlyEnv), null);

  assert.equal(resolveTtsProvider({} as NodeJS.ProcessEnv), null);
});

test('resolveGnaniVoice and resolveGnaniLanguage validate inputs against allowlist', () => {
  assert.equal(resolveGnaniVoice('Shivani'), 'Shivani');
  assert.equal(resolveGnaniVoice('Avinash'), 'Avinash');
  assert.equal(resolveGnaniVoice('InvalidVoice; drop'), 'Shivani');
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
    voice: 'Shivani',
    language: 'en-IN',
    sampleRate: 24000,
  });

  assert.deepEqual(payload, {
    text: 'Hello from Code to Reel.',
    voice: 'Shivani',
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
        voice: 'Shivani',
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
        voice: 'Shivani',
        language: 'en-IN',
        sampleRate: 24000,
      },
    },
    mockFetch,
  );

  assert.equal(capturedUrl, 'https://api.vachana.ai/api/v1/tts/inference');
  assert.equal(capturedHeaders['X-API-Key-ID'], 'vach_mock_key_123456');
  assert.equal(capturedHeaders['Content-Type'], 'application/json');
  assert.equal(capturedBody.voice, 'Shivani');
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
            voice: 'Shivani',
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

test('resolveTextProvider and resolveGnaniTextModel route LLM tasks through Gnani when configured', () => {
  const gnaniEnv = {
    GNANI_API_KEY: 'vach_single_key_123456',
  } as NodeJS.ProcessEnv;

  assert.equal(resolveTextProvider(gnaniEnv), 'gnani');
  assert.deepEqual(getActiveTextDescriptor(gnaniEnv), {
    provider: 'gnani',
    model: 'evon-v3.5',
  });
  assert.equal(resolveGnaniTextModel('evon-v3.5'), 'evon-v3.5');
  assert.equal(resolveGnaniTextModel('invalid/model'), 'evon-v3.5');
  assert.equal(resolveTextProvider({ GEMINI_API_KEY: 'gem_placeholder' } as NodeJS.ProcessEnv), 'gemini');
  assert.equal(resolveTextProvider({} as NodeJS.ProcessEnv), null);
});

test('generateGnaniChatJson calls Evon v3.5 with X-API-Key-ID, json_schema fallback, and secret redaction', async () => {
  const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  const schemaFallbackFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    calls.push({
      url: String(input),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body,
    });
    if (calls.length === 1) {
      return new Response('Unsupported json_schema keyword', { status: 400 });
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"answer":"Ok","citedPaths":[],"answeredByCode":true}' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const text = await generateGnaniChatJson(
    {
      systemInstruction: 'Return JSON.',
      prompt: 'How does it work?',
      schemaName: 'ask_director',
      schema: { type: 'object', properties: { answer: { type: 'string' } } },
      apiKey: 'vach_chat_key_123456',
    },
    schemaFallbackFetch,
  );

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://api.vachana.ai/v1/chat/completions');
  assert.equal(calls[0].headers['X-API-Key-ID'], 'vach_chat_key_123456');
  assert.equal(calls[0].body.model, 'evon-v3.5');
  assert.equal(
    (calls[0].body.response_format as { type: string }).type,
    'json_schema',
  );
  assert.equal(
    (calls[1].body.response_format as { type: string }).type,
    'json_object',
  );
  assert.equal(text, '{"answer":"Ok","citedPaths":[],"answeredByCode":true}');

  const failingKey = 'vach_llm_secret_abcdef';
  const authErrFetch = (async () =>
    new Response(`Bad token ${failingKey}`, { status: 401 })) as typeof fetch;

  await assert.rejects(
    () =>
      generateGnaniChatJson(
        {
          systemInstruction: 'Return JSON.',
          prompt: 'Test auth.',
          schemaName: 'ask_director',
          schema: { type: 'object' },
          apiKey: failingKey,
        },
        authErrFetch,
      ),
    (err: unknown) => {
      assert.ok(err instanceof GnaniApiError);
      assert.equal(err.status, 401);
      assert.equal(err.message.includes(failingKey), false);
      assert.ok(err.message.includes('[redacted]'));
      return true;
    },
  );
});

test('generateGnaniChatJson classifies Cloudflare HTML 403 blocks as upstreamBlocked and caches block TTL', async () => {
  resetGnaniChatUpstreamBlock();
  assert.equal(isGnaniChatUpstreamBlocked(), false);

  const cfFetch = (async () =>
    new Response(
      '<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title></head><body>Sorry, you have been blocked</body></html>',
      { status: 403, headers: { 'Content-Type': 'text/html; charset=UTF-8' } },
    )) as typeof fetch;

  await assert.rejects(
    () =>
      generateGnaniChatJson(
        {
          systemInstruction: 'Return JSON.',
          prompt: 'Hello.',
          schemaName: 'ask_director',
          schema: { type: 'object' },
          apiKey: 'vach_blocked_test_123456',
        },
        cfFetch,
      ),
    (err: unknown) => {
      assert.ok(err instanceof GnaniApiError);
      assert.equal(isGnaniUpstreamBlockedError(err), true);
      assert.equal(isGnaniAuthError(err), false);
      assert.equal(err.message.toLowerCase().includes('<!doctype'), false);
      assert.ok(err.message.includes('upstream firewall'));
      return true;
    },
  );

  assert.equal(isGnaniChatUpstreamBlocked(), true);
  resetGnaniChatUpstreamBlock();
  assert.equal(isGnaniChatUpstreamBlocked(), false);
});

test('synthesizeGnaniSpeech marks Abort/Timeout errors as status 504 with isTimeout', async () => {
  const timeoutFetch = (async () => {
    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  }) as typeof fetch;

  await assert.rejects(
    () =>
      synthesizeGnaniSpeech(
        {
          sceneId: 's-timeout',
          text: 'Timeout test.',
          config: {
            endpoint: 'https://api.vachana.ai/api/v1/tts/inference',
            apiKey: 'vach_timeout_test_123456',
            model: 'timbre-v3.0',
            voice: 'Shivani',
            language: 'en-IN',
            sampleRate: 24000,
          },
        },
        timeoutFetch,
      ),
    (err: unknown) => {
      assert.ok(err instanceof GnaniTtsError);
      assert.equal(err.status, 504);
      assert.equal(err.isTimeout, true);
      return true;
    },
  );
});
