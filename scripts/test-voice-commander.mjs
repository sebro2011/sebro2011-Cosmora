import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  load(url, context, nextLoad) {
    return url.endsWith('.css')
      ? { format: 'module', source: '', shortCircuit: true }
      : nextLoad(url, context);
  },
});

let dom;
let React;
let act;
let createRoot;
let useVoiceNavigation;
let FloatingVoiceControl;
let parseVoiceCommand;
let normalizeVoiceTranscript;
let getVoiceCommandNotice;
let VOICE_COMMANDS;

class MockRecognition {
  static instances = [];

  constructor() {
    this.startCalls = 0;
    this.stopCalls = 0;
    this.abortCalls = 0;
    MockRecognition.instances.push(this);
  }

  start() {
    this.startCalls += 1;
    this.onstart?.();
  }

  stop() {
    this.stopCalls += 1;
    this.onend?.();
  }

  abort() {
    this.abortCalls += 1;
    this.onend?.();
  }

  emit(results, resultIndex = 0) {
    this.onresult?.({ results, resultIndex });
  }
}

function speechResult(text, isFinal) {
  return Object.assign([{ transcript: text }], { isFinal });
}

function readState(host) {
  return JSON.parse(host.querySelector('[data-testid="voice-state"]').textContent);
}

async function click(element) {
  await act(async () => {
    element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  });
}

function Harness(props) {
  const voice = useVoiceNavigation(props);
  return React.createElement('div', null,
    React.createElement('output', { 'data-testid': 'voice-state' }, JSON.stringify({
      isListening: voice.isListening,
      transcript: voice.transcript,
      command: voice.lastCommand?.key || null,
      error: voice.error,
      notice: voice.notice,
      supported: voice.supported,
    })),
    React.createElement('button', { 'data-testid': 'toggle', onClick: voice.toggleListening }, 'toggle'),
    ...['Mars', 'zoom out', 'NOVA chat', 'tell me a joke'].map((command) => React.createElement('button', {
      key: command,
      'data-testid': `run-${command}`,
      'data-command': command,
      onClick: (event) => voice.runCommand(event.currentTarget.dataset.command),
    }, command)),
  );
}

before(async () => {
  const { JSDOM } = await import('jsdom');
  dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/explore/community',
  });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  for (const [key, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    location: dom.window.location,
    history: dom.window.history,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent,
    KeyboardEvent: dom.window.KeyboardEvent,
    localStorage: dom.window.localStorage,
    sessionStorage: dom.window.sessionStorage,
    getComputedStyle: dom.window.getComputedStyle,
    requestAnimationFrame: (callback) => setTimeout(() => callback(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
  })) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  dom.window.matchMedia = (query) => ({
    matches: false, media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    dispatchEvent() { return false; },
  });
  globalThis.matchMedia = dom.window.matchMedia;
  dom.window.scrollTo = () => {};

  React = (await import('react')).default;
  ({ act } = await import('react'));
  ({ createRoot } = await import('react-dom/client'));
  ({ useVoiceNavigation } = await import('../src/hooks/useVoiceNavigation.js'));
  ({ default: FloatingVoiceControl } = await import('../src/components/FloatingVoiceControl.jsx'));
  ({ VOICE_COMMANDS, parseVoiceCommand, normalizeVoiceTranscript, getVoiceCommandNotice } = await import('../src/lib/voiceCommands.ts'));
});

after(() => {
  dom?.window.close();
});

test('voice parser ranks specific phrases and understands all three languages', () => {
  assert.equal(parseVoiceCommand('Please open Mars!')?.target, 'mars');
  assert.equal(parseVoiceCommand('Earth lab')?.target, 'earthlab');
  assert.equal(parseVoiceCommand('zoom out')?.action, 'zoom_out');
  assert.equal(parseVoiceCommand('ASTRONOMY PICTURE OF THE DAY')?.target, 'apod');
  assert.equal(parseVoiceCommand('open 3D lab')?.target, '3d');
  assert.equal(parseVoiceCommand('NOVA chat')?.type, 'chat');
  assert.equal(parseVoiceCommand('අඟහරු පෙන්වන්න')?.target, 'mars');
  assert.equal(parseVoiceCommand('செவ்வாய் காட்டு')?.target, 'mars');
  assert.equal(parseVoiceCommand('earthquake'), null);
  assert.equal(parseVoiceCommand('tell me a joke'), null);
  assert.equal(normalizeVoiceTranscript('  Hello,   ලෝකය! '), 'hello ලෝකය');
  assert.match(getVoiceCommandNotice('unknown-command', 'si-LK'), /[\u0D80-\u0DFF]/);
  assert.match(getVoiceCommandNotice('unknown-command', 'ta-IN'), /[\u0B80-\u0BFF]/);

  for (const command of VOICE_COMMANDS) {
    for (const pattern of command.patterns) {
      assert.equal(parseVoiceCommand(pattern)?.key, command.key, `${command.key} must own “${pattern}”`);
    }
  }
});

test('speech executes only final commands once and keeps one recognition session', async (t) => {
  MockRecognition.instances = [];
  dom.window.SpeechRecognition = MockRecognition;
  const host = document.getElementById('root');
  const root = createRoot(host);
  const navigations = [];
  const cameras = [];
  const firstNavigate = (target) => navigations.push(target);
  t.after(async () => { await act(async () => root.unmount()); host.replaceChildren(); delete dom.window.SpeechRecognition; });

  await act(async () => {
    root.render(React.createElement(Harness, {
      lang: 'en-US', onNavigate: firstNavigate, onCameraAction: (action) => cameras.push(action),
    }));
  });
  assert.equal(MockRecognition.instances.length, 1);
  const recognition = MockRecognition.instances[0];
  await click(host.querySelector('[data-testid="toggle"]'));
  assert.equal(recognition.startCalls, 1);
  assert.equal(readState(host).isListening, true);

  await act(async () => recognition.emit([speechResult('Mars', false)]));
  assert.deepEqual(navigations, [], 'interim speech must not navigate');
  assert.equal(readState(host).transcript, 'Mars');

  await act(async () => recognition.emit([speechResult('Mars', true)]));
  assert.deepEqual(navigations, ['mars']);
  assert.equal(readState(host).command, 'nav_mars');
  assert.equal(readState(host).isListening, false);

  await act(async () => recognition.emit([speechResult('ISS', true)]));
  assert.deepEqual(navigations, ['mars'], 'a completed command must not fire again');

  // A new callback identity must not recreate the recognition object.
  await act(async () => {
    root.render(React.createElement(Harness, {
      lang: 'en-US', onNavigate: (target) => navigations.push(target), onCameraAction: (action) => cameras.push(action),
    }));
  });
  assert.equal(MockRecognition.instances.length, 1);

  await click(host.querySelector('[data-testid="toggle"]'));
  await click(host.querySelector('[data-testid="toggle"]'));
  await act(async () => recognition.emit([speechResult('ISS', true)]));
  assert.deepEqual(navigations, ['mars'], 'a result arriving after manual stop must be ignored');
});

test('language changes reset listening state and late starts do not restart a cancelled session', async (t) => {
  MockRecognition.instances = [];
  dom.window.SpeechRecognition = MockRecognition;
  const host = document.getElementById('root');
  const root = createRoot(host);
  t.after(async () => { await act(async () => root.unmount()); host.replaceChildren(); delete dom.window.SpeechRecognition; });

  await act(async () => root.render(React.createElement(Harness, { lang: 'en-US' })));
  assert.equal(MockRecognition.instances.length, 1);
  await click(host.querySelector('[data-testid="toggle"]'));
  assert.equal(readState(host).isListening, true);
  const first = MockRecognition.instances[0];
  await act(async () => root.render(React.createElement(Harness, { lang: 'si-LK' })));
  assert.equal(readState(host).isListening, false);
  assert.equal(first.abortCalls, 1);
  const second = MockRecognition.instances[1];
  await act(async () => {
    second.onstart();
    second.onerror?.({ error: 'aborted' });
  });
  assert.equal(readState(host).isListening, false);
});

test('typed commands share navigation, camera, chat, and unknown-command handling', async (t) => {
  MockRecognition.instances = [];
  delete dom.window.SpeechRecognition;
  delete dom.window.webkitSpeechRecognition;
  const host = document.getElementById('root');
  const root = createRoot(host);
  const navigations = [];
  const cameras = [];
  let chats = 0;
  t.after(async () => { await act(async () => root.unmount()); host.replaceChildren(); });

  await act(async () => {
    root.render(React.createElement(Harness, {
      lang: 'en-US', onNavigate: (target) => navigations.push(target),
      onCameraAction: (action) => cameras.push(action), onOpenChat: () => { chats += 1; },
    }));
  });
  assert.equal(readState(host).supported, false);

  await click(host.querySelector('[data-testid="run-Mars"]'));
  await click(host.querySelector('[data-testid="run-zoom out"]'));
  await click(host.querySelector('[data-testid="run-NOVA chat"]'));
  assert.deepEqual(navigations, ['mars']);
  assert.deepEqual(cameras, ['zoom_out']);
  assert.equal(chats, 1);

  await click(host.querySelector('[data-testid="run-tell me a joke"]'));
  assert.match(readState(host).notice, /didn’t recognize/);
  assert.deepEqual(navigations, ['mars']);
});

test('floating commander offers a working keyboard fallback and localized help', async (t) => {
  delete dom.window.SpeechRecognition;
  delete dom.window.webkitSpeechRecognition;
  const host = document.getElementById('root');
  const root = createRoot(host);
  const navigations = [];

  await act(async () => {
    root.render(React.createElement(FloatingVoiceControl, {
      lang: 'si-LK', onNavigate: (target) => navigations.push(target), onCameraAction() {},
    }));
  });
  const microphone = host.querySelector('.cosmora-voice__button');
  await click(microphone);
  assert.ok(host.querySelector('#cosmora-voice-help'), 'unsupported speech opens typed fallback directly');
  assert.match(host.textContent, /විධානයක්/);
  const input = host.querySelector('#cosmora-voice-command');
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(input, 'අඟහරු');
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  const form = input.closest('form');
  await act(async () => {
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  });
  assert.deepEqual(navigations, ['mars']);
  assert.equal(input.value, '', 'a successful typed command clears the input but keeps focus in help');

  await click(host.querySelector('button[aria-label="හඬ පැනලය වසන්න"]'));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 600)); });
  assert.ok(!host.querySelector('#cosmora-voice-panel'), 'dismissed feedback leaves after the exit animation');
});
