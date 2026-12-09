import React from 'react';
import { ArrowLeft, CheckCircle2, CloudDownload, HardDrive, Info, ShieldCheck, Wifi } from 'lucide-react';
import type { LocalResourceDownloadProgress } from '../services/localResourceDownloader';

interface LocalMoveInSheetProps {
  progress?: LocalResourceDownloadProgress | null;
  onAuthorize: () => void;
  onLater: () => void;
  onLearnMore: () => void;
}

export const LocalMoveInSheet: React.FC<LocalMoveInSheetProps> = ({
  progress,
  onAuthorize,
  onLater,
  onLearnMore,
}) => {
  const isWorking = Boolean(progress && !['installed', 'error'].includes(progress.state));
  if (progress?.state === 'installed') {
    return (
      <div className="w-full max-w-4xl mx-auto px-3.5 sm:px-6 pb-2 animate-in slide-in-from-bottom duration-300">
        <div className="rounded-2xl border border-emerald-500/25 bg-[#0d1718]/95 px-4 py-3 shadow-xl shadow-black/30 backdrop-blur-md flex items-center gap-3 text-sm text-emerald-200">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
          <span>La Librairie locale est installée et prête à être consultée hors ligne.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto px-3.5 sm:px-6 pb-2 animate-in slide-in-from-bottom duration-300">
      <section className="rounded-2xl border border-emerald-500/25 bg-[#0d121a]/95 px-4 py-4 shadow-2xl shadow-black/40 backdrop-blur-xl">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-300">
            <CloudDownload className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-white">Emménagement de XHYBRIS Nova</h2>
            {!isWorking ? (
              <p className="mt-1 text-xs leading-relaxed text-gray-400">
                XHYBRIS Nova a besoin d'environ 1 Go et d'une connexion stable ( Wi-Fi recommandé) pour emménager chez vous
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                <p className="text-xs text-emerald-200">{progress?.message || 'Installation en cours…'}</p>
                <div className="h-1.5 overflow-hidden rounded-full bg-gray-800">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                    style={{
                      width: progress?.totalBytes
                        ? `${Math.min(100, (progress.downloadedBytes / progress.totalBytes) * 100)}%`
                        : '35%',
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
        {!isWorking && (
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={onLater} className="rounded-xl px-3 py-2 text-xs text-gray-400 transition hover:bg-gray-800/70 hover:text-gray-200">
              Plus tard
            </button>
            <button type="button" onClick={onLearnMore} className="rounded-xl border border-gray-700 px-3 py-2 text-xs text-gray-300 transition hover:border-emerald-500/40 hover:text-emerald-300">
              En savoir plus
            </button>
            <button type="button" onClick={onAuthorize} className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg shadow-emerald-950/40 transition hover:bg-emerald-500 active:scale-95">
              Autoriser
            </button>
          </div>
        )}
      </section>
    </div>
  );
};

interface LocalMoveInPageProps {
  onBack: () => void;
}

export const LocalMoveInPage: React.FC<LocalMoveInPageProps> = ({ onBack }) => (
  <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#050508] px-4 py-5 text-gray-100 sm:px-8 sm:py-8">
    <div className="mx-auto w-full max-w-2xl pb-8">
      <button type="button" onClick={onBack} className="mb-8 inline-flex items-center gap-2 rounded-xl px-2 py-2 text-sm text-gray-400 transition hover:bg-gray-900 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Retour au chat
      </button>
      <div className="mb-8">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-300">
          <CloudDownload className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Emménagement de XHYBRIS Nova</h1>
        <p className="mt-3 text-sm leading-7 text-gray-400">
          XHYBRIS peut préparer un espace local sur ton téléphone pour rester utile même lorsque tu n'as plus de connexion.
        </p>
      </div>

      <div className="space-y-3">
        <section className="rounded-2xl border border-gray-800 bg-[#0b0e15] p-4 sm:p-5">
          <div className="flex gap-3"><HardDrive className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" /><div><h2 className="font-semibold text-white">Ce qui est installé</h2><p className="mt-2 text-sm leading-6 text-gray-400">La Librairie contient des fiches documentaires indexées localement. Le Synthétiseur pourra ensuite reformuler ces résultats. Tes conversations, notes et fichiers restent dans un espace séparé.</p></div></div>
        </section>
        <section className="rounded-2xl border border-gray-800 bg-[#0b0e15] p-4 sm:p-5">
          <div className="flex gap-3"><Wifi className="mt-0.5 h-5 w-5 shrink-0 text-cyan-300" /><div><h2 className="font-semibold text-white">Pourquoi une connexion stable</h2><p className="mt-2 text-sm leading-6 text-gray-400">Le téléchargement se fait après ton autorisation. Le Wi-Fi est recommandé pour éviter de consommer ton forfait mobile. XHYBRIS vérifie la taille, l'intégrité et l'espace disponible avant l'installation.</p></div></div>
        </section>
        <section className="rounded-2xl border border-gray-800 bg-[#0b0e15] p-4 sm:p-5">
          <div className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" /><div><h2 className="font-semibold text-white">Espace et contrôle</h2><p className="mt-2 text-sm leading-6 text-gray-400">Le plafond théorique est de 1 Go : 500 Mo pour le Synthétiseur, 300 Mo pour la Librairie et 200 Mo pour tes données. Ces plafonds ne sont pas téléchargés automatiquement. Tu peux supprimer les ressources locales plus tard.</p></div></div>
        </section>
        <section className="rounded-2xl border border-emerald-500/20 bg-emerald-950/10 p-4 sm:p-5">
          <div className="flex gap-3"><Info className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" /><div><h2 className="font-semibold text-white">Déroulement</h2><p className="mt-2 text-sm leading-6 text-gray-400">XHYBRIS récupère le manifeste, vérifie les quotas, télécharge le pack, contrôle son SHA-256, l'importe dans la Librairie puis reconstruit sa recherche locale. Le chat reste utilisable pendant la préparation.</p></div></div>
        </section>
      </div>
    </div>
  </div>
);
