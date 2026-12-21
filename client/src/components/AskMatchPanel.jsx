import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Sparkles, Volume2, VolumeX, ShieldCheck, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api.js';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'Who has the most wickets?',
  'What is the required run rate?',
  'How many sixes and fours so far?',
  'What happened on the last ball?',
  'What is the weather at the stadium?',
];

export function AskMatchPanel({ matchId, inputRef }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakAnswers, setSpeakAnswers] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef(null);
  const endRef = useRef(null);

  const SpeechRecognition =
    typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [history.length, asking]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const speak = (text) => {
    if (!speakAnswers || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.05;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  };

  const askQuestion = async (q) => {
    const trimmed = String(q || '').trim();
    if (!trimmed) return;
    setAsking(true);
    setVoiceError('');
    setHistory((prev) => [...prev, { id: `q-${Date.now()}`, role: 'user', text: trimmed }]);
    setQuestion('');

    try {
      const res = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: 'POST',
        body: { question: trimmed },
      });
      setHistory((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'ai',
          text: res.answer,
          refused: Boolean(res.refused),
          sources: res.sources || [],
          source: res.source || 'grounded',
        },
      ]);
      speak(res.answer);
    } catch (err) {
      setHistory((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'error', text: err.message || 'Could not reach AI analyst.' },
      ]);
    } finally {
      setAsking(false);
    }
  };

  // Bonus: Voice "Ask the match" via Web Speech API
  const toggleVoice = () => {
    if (!SpeechRecognition) {
      setVoiceError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    setVoiceError('');
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    let finalTranscript = '';

    recognition.onstart = () => setListening(true);
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalTranscript += transcript;
        else interim += transcript;
      }
      setQuestion(finalTranscript || interim);
    };
    recognition.onerror = (event) => {
      setVoiceError(`Voice error: ${event.error}`);
      setListening(false);
    };
    recognition.onend = () => {
      setListening(false);
      if (finalTranscript.trim()) {
        askQuestion(finalTranscript.trim());
      }
    };

    try {
      recognition.start();
    } catch (err) {
      setVoiceError(err.message);
      setListening(false);
    }
  };

  return (
    <div className="flex flex-col h-[350px]">
      <div className="mb-2 flex items-center justify-between text-[10px]">
        <span className="inline-flex items-center gap-1 font-medium text-violet-300">
          <ShieldCheck className="h-3 w-3" /> Strictly grounded in live DB stats
        </span>
        <button
          type="button"
          onClick={() => setSpeakAnswers((s) => !s)}
          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 transition ${
            speakAnswers
              ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
              : 'border-borderSubtle text-slate-400 hover:text-slate-200'
          }`}
          title="Read answers aloud"
          aria-pressed={speakAnswers}
        >
          {speakAnswers ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
          <span>TTS</span>
        </button>
      </div>

      {/* History */}
      <div className="flex-1 space-y-2.5 overflow-y-auto rounded-xl border border-borderSubtle bg-obsidian/60 p-3">
        {history.length === 0 ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Sparkles className="h-4 w-4 text-violet-400" />
              <span>Ask anything about the live match — tap or use your voice!</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_QUESTIONS.map((sq) => (
                <button
                  key={sq}
                  type="button"
                  onClick={() => askQuestion(sq)}
                  className="rounded-full border border-borderSubtle bg-surface px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-violet-400/50 hover:text-violet-200"
                >
                  {sq}
                </button>
              ))}
            </div>
          </div>
        ) : (
          history.map((item) => (
            <div
              key={item.id}
              className={`rounded-xl px-3 py-2 text-xs ${
                item.role === 'user'
                  ? 'ml-8 bg-emerald-500/15 border border-emerald-500/25 text-emerald-100'
                  : item.role === 'error'
                  ? 'bg-rose-500/15 border border-rose-500/40 text-rose-200'
                  : item.refused
                  ? 'mr-4 bg-amber-500/10 border border-amber-500/35 text-amber-100'
                  : 'mr-4 bg-violet-500/10 border border-violet-500/30 text-slate-100'
              }`}
            >
              <p className="leading-relaxed">{item.text}</p>
              {item.role === 'ai' && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[9px]">
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold uppercase ${
                      item.refused ? 'bg-amber-500/20 text-amber-300' : 'bg-violet-500/20 text-violet-300'
                    }`}
                  >
                    {item.refused ? 'Refused (Out of Data)' : item.source === 'ai' ? 'AI Verified' : 'DB Fact Sheet'}
                  </span>
                  {item.sources?.slice(0, 3).map((src) => (
                    <span key={src} className="rounded bg-elevated px-1.5 py-0.5 font-mono text-slate-400">
                      {src}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {asking && (
          <div className="inline-flex items-center gap-2 rounded-xl border border-violet-500/20 bg-violet-500/5 px-3 py-2 text-xs text-violet-300">
            <Sparkles className="h-3.5 w-3.5 animate-pulse" /> Checking live database…
          </div>
        )}
        <div ref={endRef} />
      </div>

      {voiceError && (
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-amber-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{voiceError}</span>
        </div>
      )}

      {/* Input + Voice mic */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion(question);
        }}
        className="mt-2.5 flex gap-2"
      >
        <button
          type="button"
          onClick={toggleVoice}
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition focus:outline-none focus:ring-2 focus:ring-violet-400 ${
            listening
              ? 'border-red-500 bg-red-500/25 text-red-300 animate-pulse'
              : 'border-borderSubtle bg-surface text-violet-300 hover:border-violet-400/60'
          }`}
          title={listening ? 'Stop voice input' : 'Ask by voice'}
          aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
          aria-pressed={listening}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <input
          ref={inputRef}
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={listening ? 'Listening… speak your question' : 'Ask stats (press / to focus)…'}
          aria-label="Ask the match a question"
          className="flex-1 rounded-xl border border-borderSubtle bg-surface px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
        />

        <button
          type="submit"
          disabled={asking || !question.trim()}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500 text-white transition hover:bg-violet-400 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-violet-300"
          aria-label="Submit question"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
