'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mic, MicOff, Sparkles, AlertCircle, HelpCircle, X, Send } from 'lucide-react';
import { useVoiceNavigation } from '../hooks/useVoiceNavigation';
import { normalizeVoiceLang } from '../lib/voiceFallback';

const UI_COPY = {
  en: {
    listening: 'LISTENING…', ready: 'VOICE COMMANDER', heard: 'Heard', command: 'Command',
    start: 'Start voice control', stop: 'Stop voice control',
    unsupported: 'Voice input is unavailable in this browser. You can type a command instead.',
    openHelp: 'Show voice commands', closeHelp: 'Hide voice commands', dismiss: 'Close voice panel',
    helpTitle: 'Say or type a command', helpBody: 'Tap the microphone, or use the keyboard fallback below.',
    navigation: 'Navigate', camera: 'Camera · 3D lab',
    examples: ['Mars', 'ISS', 'Open Earth lab', 'Exoplanets'],
    cameraExamples: ['Rotate', 'Reset view', 'Zoom in', 'Zoom out'],
    placeholder: 'Try “Open Mars”', run: 'Run', typedLabel: 'Type a command',
  },
  si: {
    listening: 'සවන් දෙමින්…', ready: 'හඬ විධානය', heard: 'අසා ඇති', command: 'විධානය',
    start: 'හඬ පාලනය ආරම්භ කරන්න', stop: 'හඬ පාලනය නවත්වන්න',
    unsupported: 'මෙම බ්‍රවුසරය හඬ ආදානයට සහාය නොදක්වයි. ඔබට විධානය ටයිප් කළ හැක.',
    openHelp: 'හඬ විධාන පෙන්වන්න', closeHelp: 'හඬ විධාන වසන්න', dismiss: 'හඬ පැනලය වසන්න',
    helpTitle: 'විධානයක් කථා කරන්න හෝ ටයිප් කරන්න', helpBody: 'මයික්‍රෆෝනය ඔබන්න, නැතහොත් පහළ යතුරුපුවරුව භාවිත කරන්න.',
    navigation: 'සංචාලනය', camera: 'කැමරාව · 3D විද්‍යාගාරය',
    examples: ['අඟහරු', 'මධ්‍යස්ථානය', 'පෘථිවි පරීක්ෂණාගාරය', 'බාහිර ග්‍රහලෝක'],
    cameraExamples: ['කැරකෙන්න', 'මුල් දසුන', 'විශාලනය', 'කුඩා කරන්න'],
    placeholder: '“අඟහරු පෙන්වන්න”', run: 'ක්‍රියාත්මක', typedLabel: 'විධානය ටයිප් කරන්න',
  },
  ta: {
    listening: 'கேட்டுக் கொண்டிருக்கிறது…', ready: 'குரல் கட்டளை', heard: 'கேட்டது', command: 'கட்டளை',
    start: 'குரல் கட்டுப்பாட்டை தொடங்கு', stop: 'குரல் கட்டுப்பாட்டை நிறுத்து',
    unsupported: 'இந்த உலாவி குரல் உள்ளீட்டை ஆதரிக்கவில்லை. நீங்கள் கட்டளையைத் தட்டச்சு செய்யலாம்.',
    openHelp: 'குரல் கட்டளைகளைக் காட்டு', closeHelp: 'குரல் கட்டளைகளை மூடு', dismiss: 'குரல் பலகையை மூடு',
    helpTitle: 'கட்டளையைப் பேசவும் அல்லது தட்டச்சு செய்யவும்', helpBody: 'மைக்ரோஃபோனைத் தட்டி, அல்லது கீழே விசைப்பலகையைப் பயன்படுத்தவும்.',
    navigation: 'வழிசெலுத்தல்', camera: 'கேமரா · 3D ஆய்வகம்',
    examples: ['செவ்வாய்', 'விண்வெளி நிலையம்', 'பூமி ஆய்வகம்', 'புறக்கோள்கள்'],
    cameraExamples: ['சுழற்று', 'மீட்டமை', 'பெரிதாக்கு', 'சிறிதாக்கு'],
    placeholder: '“செவ்வாய் காட்டு”', run: 'செயல்படுத்து', typedLabel: 'கட்டளையைத் தட்டச்சு செய்க',
  },
};

/** Voice navigation with live transcript, command feedback, and a text fallback. */
export default function FloatingVoiceControl({
  onNavigate,
  onCameraAction,
  onOpenChat,
  lang = 'en-US',
  className = '',
}) {
  const [showHelp, setShowHelp] = useState(false);
  const [typedCommand, setTypedCommand] = useState('');
  const copy = UI_COPY[normalizeVoiceLang(lang)];
  const {
    isListening,
    transcript,
    lastCommand,
    error,
    notice,
    supported,
    toggleListening,
    runCommand,
    clearFeedback,
  } = useVoiceNavigation({ onNavigate, onCameraAction, onOpenChat, lang });

  const hasFeedback = Boolean(isListening || transcript || lastCommand || error || notice);
  const submitTypedCommand = (event) => {
    event.preventDefault();
    if (runCommand(typedCommand)) setTypedCommand('');
  };

  const handleMicrophoneClick = () => {
    if (!supported) {
      setShowHelp(true);
      return;
    }
    setShowHelp(false);
    toggleListening();
  };

  return (
    <div className={`cosmora-voice fixed flex flex-col items-end gap-2 font-sans ${className}`}>
      <AnimatePresence>
        {(hasFeedback || showHelp) && (
          <motion.div
            id="cosmora-voice-panel"
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            className="cosmora-voice__panel w-80 max-w-[calc(100vw-2rem)] p-3 rounded-[14px] apple-liquid-glass shadow-2xl text-xs space-y-2"
            aria-label={copy.ready}
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2 font-mono text-[10px]">
              <span className="flex items-center gap-1.5 text-cyan-300 font-bold">
                {isListening ? (
                  <><span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" /><span>{copy.listening}</span></>
                ) : (
                  <span>{copy.ready}</span>
                )}
              </span>
              {!isListening && (
                <button
                  type="button"
                  onClick={() => { setShowHelp(false); clearFeedback(); }}
                  className="text-ink-3 hover:text-ink transition cursor-pointer"
                  aria-label={copy.dismiss}
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              {transcript && <p aria-live="off" className="text-ink-2 text-xs"><span className="text-ink-4">{copy.heard}:</span> “{transcript}”</p>}
              {lastCommand && (
                <div role="status" className="flex items-center gap-1.5 text-signal font-mono text-[11px] font-bold">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{copy.command}: {lastCommand.label}</span>
                </div>
              )}
              {notice && <p role="status" className="text-ink-2 leading-relaxed">{notice}</p>}
            </div>

            {error && (
              <div role="alert" className="flex items-start gap-1.5 text-critical text-[11px] leading-relaxed">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {showHelp && (
              <div id="cosmora-voice-help" className="pt-2 border-t border-white/10 text-[10px] text-ink-3 space-y-2">
                <div>
                  <p className="font-semibold text-ink-2">{copy.helpTitle}</p>
                  <p className="mt-1 leading-relaxed">{copy.helpBody}</p>
                </div>
                <div>
                  <p className="font-mono font-bold text-cyan-300">{copy.navigation}</p>
                  <p className="mt-1 leading-relaxed">{copy.examples.join(' · ')}</p>
                </div>
                <div>
                  <p className="font-mono font-bold text-cyan-300">{copy.camera}</p>
                  <p className="mt-1 leading-relaxed">{copy.cameraExamples.join(' · ')}</p>
                </div>
                <form onSubmit={submitTypedCommand} className="flex gap-1.5 pt-1">
                  <label htmlFor="cosmora-voice-command" className="sr-only">{copy.typedLabel}</label>
                  <input
                    id="cosmora-voice-command"
                    type="text"
                    value={typedCommand}
                    onChange={(event) => setTypedCommand(event.target.value)}
                    placeholder={copy.placeholder}
                    maxLength={200}
                    autoComplete="off"
                    className="min-w-0 flex-1 rounded-[9px] border border-line bg-abyss/60 px-2.5 py-2 text-xs text-ink placeholder:text-ink-4 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
                  />
                  <button type="submit" disabled={!typedCommand.trim()} className="inline-flex items-center gap-1 rounded-[9px] border border-cyan-400/40 bg-cyan-400/15 px-2.5 py-2 text-ink hover:bg-cyan-400/25 disabled:opacity-40 disabled:cursor-not-allowed">
                    <Send className="w-3.5 h-3.5" /><span>{copy.run}</span>
                  </button>
                </form>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="cosmora-voice__actions flex items-center gap-2">
        <button
          type="button"
          className="cosmora-voice__help-button"
          onClick={() => setShowHelp((value) => !value)}
          aria-expanded={showHelp}
          aria-controls="cosmora-voice-panel"
          aria-label={showHelp ? copy.closeHelp : copy.openHelp}
          title={showHelp ? copy.closeHelp : copy.openHelp}
        >
          {showHelp ? <X size={16} /> : <HelpCircle size={16} />}
        </button>
        <button
          type="button"
          className="cosmora-voice__button lg-specular"
          onClick={handleMicrophoneClick}
          aria-pressed={isListening}
          aria-label={supported ? (isListening ? copy.stop : copy.start) : copy.openHelp}
          title={supported ? (isListening ? copy.stop : copy.start) : copy.unsupported}
          data-supported={supported}
        >
          {supported ? <Mic size={23} aria-hidden="true" /> : <MicOff size={23} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
