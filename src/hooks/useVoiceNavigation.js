'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { getVoiceFallbackMessage } from '../lib/voiceFallback.ts';
import { getVoiceCommandNotice, parseVoiceCommand } from '../lib/voiceCommands.ts';

/**
 * Browser speech recognition for one command at a time.
 *
 * Interim transcripts are shown to the user, but only a final result is
 * executed. This prevents a single phrase such as "Mars" from navigating
 * repeatedly while the browser is still refining its transcript.
 */
export function useVoiceNavigation({ onNavigate, onCameraAction, onOpenChat, lang = 'en-US' } = {}) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [lastCommand, setLastCommand] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [supported, setSupported] = useState(false);

  const recognitionRef = useRef(null);
  const manualStopRef = useRef(false);
  const listeningRef = useRef(false);
  const finalHandledRef = useRef(false);
  const callbacksRef = useRef({ onNavigate, onCameraAction, onOpenChat });
  callbacksRef.current = { onNavigate, onCameraAction, onOpenChat };

  const updateListening = useCallback((value) => {
    listeningRef.current = value;
    setIsListening(value);
  }, []);

  const executeCommand = useCallback((command) => {
    setLastCommand(command);
    setNotice(null);
    setError(null);
    const callbacks = callbacksRef.current;
    if (command.type === 'navigate' && command.target) {
      callbacks.onNavigate?.(command.target, command);
    } else if (command.type === 'camera' && command.action) {
      callbacks.onCameraAction?.(command.action, command);
    } else if (command.type === 'chat') {
      callbacks.onOpenChat?.();
    }
  }, []);

  const clearFeedback = useCallback(() => {
    setTranscript('');
    setLastCommand(null);
    setError(null);
    setNotice(null);
  }, []);

  const stopListening = useCallback(() => {
    manualStopRef.current = true;
    finalHandledRef.current = true;
    const recognition = recognitionRef.current;
    if (recognition) {
      try { recognition.stop(); } catch (_) { /* already stopped */ }
    }
    updateListening(false);
  }, [updateListening]);

  /** Shared by speech results and the keyboard fallback in FloatingVoiceControl. */
  const runCommand = useCallback((text) => {
    const value = String(text ?? '').trim();
    if (!value) return false;
    if (listeningRef.current) stopListening();
    setTranscript(value);
    const command = parseVoiceCommand(value);
    if (!command) {
      setLastCommand(null);
      setError(null);
      setNotice(getVoiceCommandNotice('unknown-command', lang));
      return false;
    }
    executeCommand(command);
    return true;
  }, [executeCommand, lang, stopListening]);

  const startListening = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) {
      setNotice(null);
      setError(getVoiceFallbackMessage('unsupported', lang));
      return;
    }
    if (listeningRef.current) return;

    manualStopRef.current = false;
    finalHandledRef.current = false;
    setTranscript('');
    setLastCommand(null);
    setNotice(null);
    setError(null);
    try {
      recognition.lang = lang;
      recognition.start();
      updateListening(true);
    } catch (err) {
      updateListening(false);
      const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : 'unknown';
      // Some browsers throw InvalidStateError when a previous session is still
      // winding down. Treat that as an active session rather than an error.
      if (name === 'InvalidStateError') {
        updateListening(true);
        return;
      }
      setError(getVoiceFallbackMessage(name, lang));
    }
  }, [lang, updateListening]);

  const toggleListening = useCallback(() => {
    if (listeningRef.current) stopListening();
    else startListening();
  }, [startListening, stopListening]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSupported(false);
      updateListening(false);
      return undefined;
    }

    setSupported(true);
    updateListening(false);
    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = lang;
    recognitionRef.current = recognition;
    let alive = true;

    recognition.onstart = () => {
      if (!alive || manualStopRef.current) {
        updateListening(false);
        return;
      }
      finalHandledRef.current = false;
      updateListening(true);
      setError(null);
    };

    recognition.onresult = (event) => {
      if (!alive || manualStopRef.current) return;
      let interim = '';
      let final = '';
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const text = result?.[0]?.transcript || '';
        if (result.isFinal) final += ` ${text}`;
        else interim += ` ${text}`;
      }
      setTranscript(`${final} ${interim}`.trim());

      // A final result is an intent, not a live transcript update. Execute the
      // first new final result once and ignore subsequent interim events.
      if (finalHandledRef.current) return;
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (!result.isFinal) continue;
        const text = result?.[0]?.transcript?.trim();
        if (!text) continue;
        finalHandledRef.current = true;
        runCommand(text);
        break;
      }
    };

    recognition.onerror = (event) => {
      if (!alive) return;
      if (manualStopRef.current) {
        updateListening(false);
        return;
      }
      if (event.error === 'no-speech') {
        setNotice(getVoiceCommandNotice('no-speech', lang));
        updateListening(false);
        return;
      }
      if (event.error === 'aborted' && manualStopRef.current) {
        updateListening(false);
        return;
      }
      setNotice(null);
      setError(getVoiceFallbackMessage(event.error, lang));
      updateListening(false);
    };

    recognition.onend = () => {
      if (alive) updateListening(false);
    };

    return () => {
      alive = false;
      manualStopRef.current = true;
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try { recognition.abort(); } catch (_) { /* already closed */ }
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      listeningRef.current = false;
    };
  }, [lang, runCommand, updateListening]);

  return {
    isListening,
    transcript,
    lastCommand,
    error,
    notice,
    supported,
    toggleListening,
    startListening,
    stopListening,
    runCommand,
    clearFeedback,
  };
}

export default useVoiceNavigation;
