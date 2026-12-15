import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Loader2,
  Mic,
  MicOff,
  ArrowUp,
  ArrowDown,
  Paperclip,
} from 'lucide-react';
import { LocalMoveInSheet, type LocalMoveInSummary } from '../LocalMoveIn';
import type { LocalResourceDownloadProgress } from '../../services/localResourceDownloader';

interface ChatComposerProps {
  isAdmin: boolean;
  isThinking: boolean;
  prefilledText?: string;
  onClearPrefill?: () => void;
  onSendMessage: (text: string) => void;
  onOpenAttach?: () => void;
  onScrollUnits: (direction: 'up' | 'down') => void;
  showLocalMoveIn?: boolean;
  localMoveInProgress?: LocalResourceDownloadProgress | null;
  localMoveInPackSummary?: LocalMoveInSummary | null;
  onAuthorizeLocalMoveIn?: () => void;
  onLaterLocalMoveIn?: () => void;
  onLearnMoreLocalMoveIn?: () => void;
  onDismissLocalMoveIn?: () => void;
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  isAdmin,
  isThinking,
  prefilledText,
  onClearPrefill,
  onSendMessage,
  onOpenAttach,
  onScrollUnits,
  showLocalMoveIn = false,
  localMoveInProgress = null,
  localMoveInPackSummary = null,
  onAuthorizeLocalMoveIn,
  onLaterLocalMoveIn,
  onLearnMoreLocalMoveIn,
  onDismissLocalMoveIn,
}) => {
  const [inputText, setInputText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (prefilledText !== undefined && prefilledText !== '') {
      setInputText(prefilledText);
      setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          const len = prefilledText.length;
          inputRef.current.setSelectionRange(len, len);
        }
      }, 50);
      onClearPrefill?.();
    }
  }, [prefilledText, onClearPrefill]);

  useEffect(() => {
    const textarea = inputRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 128)}px`;
  }, [inputText]);

  const handleToggleVoice = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert("La reconnaissance vocale n'est pas supportée sur ce navigateur.");
      return;
    }

    if (isRecording) {
      setIsRecording(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'fr-FR';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => setIsRecording(true);
      recognition.onend = () => setIsRecording(false);
      recognition.onerror = () => setIsRecording(false);

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInputText(prev => (prev ? `${prev} ${transcript}` : transcript));
      };

      recognition.start();
    } catch (e) {
      console.error(e);
      setIsRecording(false);
    }
  };

  const sendCurrentMessage = () => {
    const trimmed = inputText.trim();
    if (!trimmed || isThinking) return;
    onSendMessage(trimmed);
    setInputText('');
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendCurrentMessage();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Entrée seule = retour à la ligne. Ctrl/Cmd + Entrée = envoi rapide.
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      sendCurrentMessage();
    }
  };

  const quickPills = isAdmin
    ? [
        { label: 'C’est quoi...', text: "c'est quoi " },
        { label: 'Pourquoi...', text: 'pourquoi ' },
        { label: 'Retenir un fait', text: 'retiens: ' },
        { label: 'Règle tous les...', text: 'retiens: tous les ' },
        { label: 'Lier concepts', text: 'lie: ' },
        { label: 'Générer idées', text: 'idees 5: ' },
        { label: 'Traduire', text: 'traduis en anglais: ' },
        { label: 'Lister mémoire', text: 'lister: memoire' },
      ]
    : [
        { label: 'Poser une question', text: 'Je voudrais savoir ' },
        { label: 'Explique-moi', text: 'Explique-moi ' },
        { label: 'Créer une note', text: 'Crée une note : ' },
        { label: 'Aide-moi à rédiger', text: 'Aide-moi à rédiger ' },
        { label: 'Recherche une information', text: 'Recherche une information sur ' },
      ];

  return (
    <>
      {/* Floating Scroll Buttons */}
      <div className="absolute right-4 bottom-24 sm:bottom-28 z-20 flex flex-col gap-1.5 opacity-70 hover:opacity-100 transition-opacity">
        <button
          onClick={() => onScrollUnits('up')}
          className="w-8 h-8 rounded-full bg-[#121622]/90 border border-gray-700 text-gray-300 hover:text-white flex items-center justify-center shadow-lg shadow-black/40 backdrop-blur-md active:scale-95"
          title="Défiler vers le haut"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
        <button
          onClick={() => onScrollUnits('down')}
          className="w-8 h-8 rounded-full bg-[#121622]/90 border border-gray-700 text-gray-300 hover:text-white flex items-center justify-center shadow-lg shadow-black/40 backdrop-blur-md active:scale-95"
          title="Défiler vers le bas"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      </div>

      {/* Quick Action Pills : îlots flottants avec ombres douces */}
      <div className="shrink-0 flex-shrink-0 px-3.5 sm:px-6 py-1.5 bg-transparent overflow-x-auto flex items-center gap-2 no-scrollbar z-10">
        <div className="max-w-4xl mx-auto w-full flex items-center gap-2">
          {quickPills.map((pill, idx) => (
            <button
              key={idx}
              onClick={() => setInputText(pill.text)}
              className="flex-shrink-0 px-3.5 py-1.5 rounded-full bg-[#121622]/85 hover:bg-[#181e2e] border border-gray-800/80 hover:border-emerald-500/40 text-[11px] sm:text-xs font-medium text-gray-300 hover:text-emerald-300 shadow-md shadow-black/30 backdrop-blur-md transition-all active:scale-95"
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {!isAdmin && showLocalMoveIn && onAuthorizeLocalMoveIn && onLaterLocalMoveIn && onLearnMoreLocalMoveIn && (
        <LocalMoveInSheet
          progress={localMoveInProgress}
          packSummary={localMoveInPackSummary}
          onAuthorize={onAuthorizeLocalMoveIn}
          onLater={onLaterLocalMoveIn}
          onLearnMore={onLearnMoreLocalMoveIn}
          onDismiss={onDismissLocalMoveIn}
        />
      )}

      {/* Input Form Bar : capsule flottante avec ombres douces */}
      <div className="shrink-0 flex-shrink-0 px-3.5 sm:px-6 pb-3.5 sm:pb-6 pt-1 bg-transparent z-20">
        <form onSubmit={handleFormSubmit} className="max-w-4xl mx-auto">
          <div className="flex items-end gap-2 rounded-2xl bg-[#121622]/90 backdrop-blur-md border border-gray-800/90 hover:border-gray-700/80 focus-within:border-emerald-500/50 p-2 shadow-2xl shadow-black/60 transition-all">
            {onOpenAttach && (
              <button
                type="button"
                onClick={onOpenAttach}
                className="p-2.5 rounded-xl text-gray-400 hover:bg-gray-800/70 hover:text-emerald-300 transition-all shrink-0"
                title="Joindre un document"
                aria-label="Joindre un document"
              >
                <Paperclip className="w-4 h-4" />
              </button>
            )}
            <textarea
              ref={inputRef}
              rows={1}
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder={
                isAdmin
                  ? "Pose une question, écris 'pourquoi...', ou 'retiens: sujet = définition'..."
                  : 'Écris ton message...'
              }
              className="flex-1 w-full max-h-32 min-h-[42px] resize-none overflow-y-auto bg-transparent px-2.5 py-2 text-xs sm:text-sm leading-relaxed text-white placeholder-gray-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleToggleVoice}
              className={`p-2.5 rounded-xl transition-all shrink-0 ${
                isRecording
                  ? 'bg-rose-500/20 text-rose-400 animate-pulse'
                  : 'text-gray-400 hover:bg-gray-800/70 hover:text-white'
              }`}
              title={isRecording ? 'Arrêter dictée' : 'Dicter vocalement en français'}
            >
              {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            {inputText.trim() && (
              <button
                type="submit"
                disabled={isThinking}
                className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white shadow-lg shadow-emerald-950/50 transition active:scale-95 shrink-0"
                title={isThinking ? 'XHYBRIS Nova réfléchit...' : 'Envoyer'}
              >
                {isThinking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            )}
          </div>
        </form>
      </div>
    </>
  );
};
