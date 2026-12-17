/// <reference types="node" />
import { createRequire } from 'module';
import { EventEmitter } from 'events';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const {
  parseHeaderLines,
  buildHttpCommandRequest,
  companionVariables,
  CompanionPusher,
  handleApiRequest,
  parsePlayoutRoute,
} = require('../../bridge-server/integrations.js');

describe('custom HTTP commands', () => {
  it('URL-encodes the command into the URL template', () => {
    const request = buildHttpCommandRequest('PLAYER 1-1 START', { urlTemplate: 'http://studio:8000/run?cmd={command}' });
    expect(request).toEqual({
      url: 'http://studio:8000/run?cmd=PLAYER%201-1%20START',
      method: 'GET',
      headers: {},
      body: null,
    });
  });

  it('requests a command that is a full URL as-is', () => {
    const request = buildHttpCommandRequest(' https://hue.local/api/lights/1/on ', { urlTemplate: 'http://ignored/{command}' });
    expect(request.url).toBe('https://hue.local/api/lights/1/on');
  });

  it('JSON-escapes the command in a JSON body and sets the content type', () => {
    const request = buildHttpCommandRequest('say "hi"', {
      httpMethod: 'post',
      urlTemplate: 'http://ha.local:8123/api/webhook/onair',
      bodyTemplate: '{"action":"{command}"}',
    });
    expect(request.method).toBe('POST');
    expect(JSON.parse(request.body)).toEqual({ action: 'say "hi"' });
    expect(request.headers['Content-Type']).toBe('application/json');
  });

  it('keeps a user-supplied content type and does not send a body with GET', () => {
    const post = buildHttpCommandRequest('x', {
      httpMethod: 'PUT', urlTemplate: 'http://a/', bodyTemplate: 'cmd={command}',
      contentType: 'application/x-www-form-urlencoded', headers: 'content-type: text/plain',
    });
    expect(post.headers).toEqual({ 'content-type': 'text/plain' });
    expect(post.body).toBe('cmd=x');

    const get = buildHttpCommandRequest('x', { urlTemplate: 'http://a/', bodyTemplate: 'ignored' });
    expect(get.body).toBeNull();
  });

  it('rejects missing templates, unknown methods and non-http URLs', () => {
    expect(() => buildHttpCommandRequest('x', {})).toThrow(/URL template/);
    expect(() => buildHttpCommandRequest('x', { urlTemplate: 'http://a/', httpMethod: 'TRACE' })).toThrow(/method/);
    expect(() => buildHttpCommandRequest('x', { urlTemplate: 'file:///etc/passwd' })).toThrow(/http/);
  });

  it('parses header lines and skips invalid ones', () => {
    expect(parseHeaderLines('Authorization: Bearer abc:def\nbroken line\n: novalue\nBad Name: x\r\nX-Key:1')).toEqual({
      Authorization: 'Bearer abc:def',
      'X-Key': '1',
    });
  });
});

describe('Companion variables', () => {
  const state = { onAir: true, speakerMuted: true, silenceAlarm: false, mixerConnected: true, sceneName: 'Ochtend', sceneNumber: 3 };

  it('maps the app state to string variables with the prefix', () => {
    expect(companionVariables(state, 'studio_')).toEqual({
      studio_onair: '1', studio_speakers_muted: '1', studio_silence: '0',
      studio_mixer: '1', studio_scene: 'Ochtend', studio_scene_number: '3',
    });
    expect(Object.keys(companionVariables(state, 'bad prefix/'))[0]).toBe('xair_onair');
    expect(companionVariables({ ...state, muteGroups: [true, false, null, false] }, 'studio_')).toMatchObject({
      studio_mutegroup_1: '1', studio_mutegroup_2: '0', studio_mutegroup_3: '', studio_mutegroup_4: '0',
    });
  });

  it('only sends changed values and retries values Companion rejected after a while', async () => {
    const send = vi.fn().mockResolvedValue({ success: true });
    let now = 0;
    const pusher = new CompanionPusher(send, () => now);
    expect(await pusher.push(state)).toEqual([]); // disabled: nothing sent

    pusher.configure({ enabled: true, host: '127.0.0.1', port: 8000, prefix: 'xair_' });
    await pusher.push(state);
    expect(send).toHaveBeenCalledTimes(6);
    expect(send.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      url: 'http://127.0.0.1:8000/api/custom-variable/xair_onair/value?value=1',
    });

    send.mockClear();
    send.mockRejectedValueOnce({ error: 'HTTP 404' });
    await pusher.push({ ...state, onAir: false });
    expect(send).toHaveBeenCalledTimes(1);

    send.mockClear();
    await pusher.push({ ...state, onAir: false });
    expect(send).not.toHaveBeenCalled(); // not at once: maybe it does not exist in Companion
    now = 30_000;
    await pusher.push({ ...state, onAir: false });
    expect(send).toHaveBeenCalledTimes(1); // the failed value is retried
    send.mockClear();
    await pusher.push({ ...state, onAir: false });
    expect(send).not.toHaveBeenCalled();
  });

  it('adds the playout variables while the app sends its playout', () => {
    const playout = {
      automation: true,
      next: 'B',
      decks: [
        { id: 'A', status: 'playing', title: 'Oons heurde nie klaage', artist: 'CV Fienut', remaining: 187, fading: false },
        { id: 'B', status: 'empty', title: '', artist: '', remaining: null, fading: false },
      ],
      carts: [
        { number: 1, title: 'Jingle', playing: true, color: 'teal', remaining: 4 },
        { number: 2, title: '', playing: false, remaining: null },
      ],
    };
    expect(companionVariables({ ...state, playout }, 'x_')).toMatchObject({
      x_automation: '1',
      x_next: 'B',
      x_deck_a_status: 'playing',
      x_deck_a_title: 'Oons heurde nie klaage',
      x_deck_a_artist: 'CV Fienut',
      x_deck_a_remaining: '3:07',
      x_deck_b_status: 'empty',
      x_deck_b_remaining: '',
      x_cart_1: 'playing',
      x_cart_1_remaining: '0:04',
      x_cart_1_color: 'teal',
      x_cart_2: 'empty',
      x_cart_2_color: 'grey',
    });
    expect(Object.keys(companionVariables(state, 'x_'))).not.toContain('x_automation');
  });
});

describe('playout buttons', () => {
  it('reads the button from the path', () => {
    expect(parsePlayoutRoute('/api/playout/deck/a/toggle')).toEqual({ type: 'deck', deck: 'A', action: 'toggle' });
    expect(parsePlayoutRoute('/api/playout/deck/C/FADE')).toEqual({ type: 'deck', deck: 'C', action: 'fade' });
    expect(parsePlayoutRoute('/api/playout/next')).toEqual({ type: 'next' });
    expect(parsePlayoutRoute('/api/playout/cart/12')).toEqual({ type: 'cart', number: 12 });
    expect(parsePlayoutRoute('/api/playout/carts/stop')).toEqual({ type: 'stopCarts' });
    expect(parsePlayoutRoute('/api/playout/automation/toggle')).toEqual({ type: 'automation', mode: 'toggle' });
    for (const bad of ['/api/playout/deck/d/play', '/api/playout/deck/a/eject', '/api/playout/cart/0', '/api/playout/cart/100', '/api/playout/automation/maybe']) {
      expect(parsePlayoutRoute(bad)).toBeNull();
    }
  });
});

function fakeRequest(method: string, url: string, body = '', headers: Record<string, string> = {}) {
  const req = Object.assign(new EventEmitter(), { method, url, headers, destroy: vi.fn() });
  setTimeout(() => {
    if (body) req.emit('data', body);
    req.emit('end');
  }, 0);
  return req;
}

function fakeResponse() {
  const res = {
    status: 0,
    body: undefined as unknown as Record<string, unknown>,
    setHeader: vi.fn(),
    writeHead(status: number) { res.status = status; },
    end(text: string) { res.body = JSON.parse(text); },
  };
  return res;
}

function apiContext(overrides = {}) {
  return {
    isAuthorized: () => true,
    getStatus: () => ({ onAir: true }),
    getScenes: () => [{ number: 1, name: 'Show' }],
    loadScene: vi.fn(() => true),
    setMuteGroup: vi.fn((group: number, mode: string) => ({ ok: true, active: mode !== 'off' })),
    runCommand: vi.fn(async (command: string) => ({ success: true, statusCode: 200, command })),
    getPlayout: () => ({ automation: false, next: 'A', decks: [], carts: [] }),
    runPlayout: vi.fn(async () => ({ ok: true })),
    ...overrides,
  };
}

describe('bridge HTTP API', () => {
  it('ignores paths outside /api/', async () => {
    expect(await handleApiRequest(fakeRequest('GET', '/'), fakeResponse(), apiContext())).toBe(false);
  });

  it('refuses unauthorized callers before doing anything', async () => {
    const ctx = apiContext({ isAuthorized: () => false });
    const res = fakeResponse();
    await handleApiRequest(fakeRequest('POST', '/api/scene/1/load'), res, ctx);
    expect(res.status).toBe(403);
    expect(ctx.loadScene).not.toHaveBeenCalled();
  });

  it('serves status and scenes', async () => {
    const res = fakeResponse();
    await handleApiRequest(fakeRequest('GET', '/api/status'), res, apiContext());
    expect(res.body).toEqual({ ok: true, onAir: true });
  });

  it('loads 1-based scenes and validates the number', async () => {
    const ctx = apiContext();
    const res = fakeResponse();
    await handleApiRequest(fakeRequest('POST', '/api/scene/3/load/'), res, ctx);
    expect(ctx.loadScene).toHaveBeenCalledWith(2);
    expect(res.status).toBe(200);

    const bad = fakeResponse();
    await handleApiRequest(fakeRequest('POST', '/api/scene/65/load'), bad, ctx);
    expect(bad.status).toBe(400);
  });

  it('switches mute groups 1-4, POST only', async () => {
    const ctx = apiContext();
    const res = fakeResponse();
    await handleApiRequest(fakeRequest('POST', '/api/mutegroup/2/toggle'), res, ctx);
    expect(ctx.setMuteGroup).toHaveBeenCalledWith(2, 'toggle');
    expect(res.body).toEqual({ ok: true, muteGroup: 2, active: true });

    const get = fakeResponse();
    await handleApiRequest(fakeRequest('GET', '/api/mutegroup/2/on'), get, ctx);
    expect(get.status).toBe(405);

    const refused = fakeResponse();
    const offline = apiContext({ setMuteGroup: () => ({ ok: false, status: 503, error: 'Mixer not connected' }) });
    await handleApiRequest(fakeRequest('POST', '/api/mutegroup/1/on'), refused, offline);
    expect(refused.status).toBe(503);
    expect(refused.body).toEqual({ ok: false, error: 'Mixer not connected' });
  });

  it('only accepts actions over POST', async () => {
    const ctx = apiContext();
    const res = fakeResponse();
    await handleApiRequest(fakeRequest('GET', '/api/radio/command?command=STOP'), res, ctx);
    expect(res.status).toBe(405);
    expect(ctx.runCommand).not.toHaveBeenCalled();
  });

  it('reads the command from the query, JSON, form or text body', async () => {
    const ctx = apiContext();
    await handleApiRequest(fakeRequest('POST', '/api/radio/command?command=A'), fakeResponse(), ctx);
    await handleApiRequest(fakeRequest('POST', '/api/radio/command', '{"command":"B"}', { 'content-type': 'application/json' }), fakeResponse(), ctx);
    await handleApiRequest(fakeRequest('POST', '/api/radio/command', 'command=C+D', { 'content-type': 'application/x-www-form-urlencoded' }), fakeResponse(), ctx);
    await handleApiRequest(fakeRequest('POST', '/api/radio/command', 'E'), fakeResponse(), ctx);
    expect(ctx.runCommand.mock.calls.map(c => c[0])).toEqual(['A', 'B', 'C D', 'E']);

    const missing = fakeResponse();
    await handleApiRequest(fakeRequest('POST', '/api/radio/command'), missing, ctx);
    expect(missing.status).toBe(400);
  });

  it('serves the playout, or 503 while the app is not running', async () => {
    const res = fakeResponse();
    await handleApiRequest(fakeRequest('GET', '/api/playout'), res, apiContext());
    expect(res.body).toEqual({ ok: true, automation: false, next: 'A', decks: [], carts: [] });
    const gone = fakeResponse();
    await handleApiRequest(fakeRequest('GET', '/api/playout'), gone, apiContext({ getPlayout: () => null }));
    expect(gone.status).toBe(503);
  });

  it('passes playout buttons to the app, POST only', async () => {
    const ctx = apiContext();
    const res = fakeResponse();
    await handleApiRequest(fakeRequest('POST', '/api/playout/deck/b/play'), res, ctx);
    expect(ctx.runPlayout).toHaveBeenCalledWith({ type: 'deck', deck: 'B', action: 'play' });
    expect(res.body).toEqual({ ok: true });

    const get = fakeResponse();
    await handleApiRequest(fakeRequest('GET', '/api/playout/next'), get, ctx);
    expect(get.status).toBe(405);
    const unknown = fakeResponse();
    await handleApiRequest(fakeRequest('POST', '/api/playout/rewind'), unknown, ctx);
    expect(unknown.status).toBe(404);
    expect(ctx.runPlayout).toHaveBeenCalledTimes(1);
  });

  it('reports a refused playout button with the app\'s reason', async () => {
    const res = fakeResponse();
    await handleApiRequest(fakeRequest('POST', '/api/playout/cart/3'), res,
      apiContext({ runPlayout: async () => ({ ok: false, status: 409, error: 'That cart is empty' }) }));
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ ok: false, error: 'That cart is empty' });
  });

  it('reports a failed playout command as 502', async () => {
    const res = fakeResponse();
    await handleApiRequest(fakeRequest('POST', '/api/radio/command?command=X'), res,
      apiContext({ runCommand: async () => ({ success: false, error: 'No radio software configured' }) }));
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ ok: false, error: 'No radio software configured' });
  });
});
