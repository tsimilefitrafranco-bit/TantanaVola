import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Lock,
  PiggyBank,
  ShieldCheck,
  ZoomIn,
} from 'lucide-react';
import { ImageLightbox } from './ImageLightbox';
import { LandingFaqSection } from './LandingFaqSection';

interface LandingPageProps {
  onGoRegister: () => void;
  onGoLogin: () => void;
}

interface PreviewItem {
  id: 'dashboard' | 'summary' | 'expenses';
  tabLabel: string;
  title: string;
  caption: string;
  imageSrc: string;
  imageAlt: string;
}

const PREVIEW_ITEMS: PreviewItem[] = [
  {
    id: 'dashboard',
    tabLabel: 'Tabilao fototra',
    title: 'Topi-maso ny toe-bolanao',
    caption:
      'Hita eo no ho eo ny vola ananana ankehitriny, ny vola azo ampiasaina am-pilaminana, ny vola efa niditra, ary ny vola efa nivoaka.',
    imageSrc: '/previews/dashboard-preview.png',
    imageAlt:
      'Sarin’ny tabilao fototra TantanaVola mampiseho ny vola ananana, vola efa niditra ary vola efa nivoaka',
  },
  {
    id: 'summary',
    tabLabel: 'Miditra sy mivoaka',
    title: 'Fampitahana sy famintinana ara-bola',
    caption:
      'Fanaraha-maso ny fifandanjan’ny vola voaray, ny fandaniana araka ny sokajy, ny tahiry voaangona, ary ny fampahatsiahivana maika.',
    imageSrc: '/previews/dashboard-summary-preview.png',
    imageAlt:
      'Sarin’ny famintinana ara-bola TantanaVola mampiseho ny fampitahana vola miditra sy mivoaka ary ny sokajy fandaniana',
  },
  {
    id: 'expenses',
    tabLabel: 'Fandaniana sy trosa',
    title: 'Fanaraha-maso ny fandaniana sy trosa',
    caption:
      'Fandaminana ny vola nomanina sy efa naloa, ary fanaraha-maso ny fe-potoana sy ny trosa tokony haverina.',
    imageSrc: '/previews/expenses-preview.png',
    imageAlt:
      'Sarin’ny pejy Vola haloavana ao amin’ny TantanaVola mampiseho ny fandaniana nomanina sy efa naloa',
  },
];

const BENEFITS = [
  {
    number: '01',
    title: 'Fanaraha-maso trosa',
    description:
      'Manampy anao hanara-maso ny vola tokony horaisinao sy ny vola tokony haloanao.',
    icon: ClipboardList,
  },
  {
    number: '02',
    title: 'Kajy fandaniana mandeha ho azy',
    description:
      'Manampy anao hahafantatra ny vola miditra sy mivoaka ary hanara-maso ny fandanianao.',
    icon: BarChart3,
  },
  {
    number: '03',
    title: 'Fanomanana tahiry',
    description:
      'Manampy anao hanokana vola sy hanomana ny tahirinao.',
    icon: PiggyBank,
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onGoRegister,
  onGoLogin,
}) => {
  const [activePreviewId, setActivePreviewId] =
    useState<PreviewItem['id']>('dashboard');
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  const activePreview =
    PREVIEW_ITEMS.find((item) => item.id === activePreviewId) ?? PREVIEW_ITEMS[0];

  return (
    <div className="min-h-screen w-full max-w-full bg-slate-50 text-slate-900">
      {/* Top Bar (Clean 3-zone header: Brand — Nav Links — Single Primary Action) */}
      <header className="sticky top-0 z-30 w-full border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <a
            href="#fandraisana"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <img
              src="/icon.svg"
              alt="TantanaVola"
              className="h-7 w-7 rounded-md shrink-0"
              referrerPolicy="no-referrer"
            />
            <span className="text-lg font-bold tracking-tight text-slate-900">
              TantanaVola
            </span>
          </a>

          <nav
            aria-label="Fitetezana fandraisana"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#topi-maso"
              className="whitespace-nowrap transition-colors hover:text-slate-900"
            >
              Topi-maso
            </a>
            <a
              href="#tombontsoa"
              className="whitespace-nowrap transition-colors hover:text-slate-900"
            >
              Tombontsoa
            </a>
            <a
              href="#fanontaniana"
              className="whitespace-nowrap transition-colors hover:text-slate-900"
            >
              Fanontaniana
            </a>
            <button
              type="button"
              onClick={onGoRegister}
              className="whitespace-nowrap transition-colors hover:text-slate-900"
            >
              Hangataka kaonty
            </button>
          </nav>

          <button
            type="button"
            onClick={onGoLogin}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white whitespace-nowrap shrink-0 shadow-2xs transition-colors hover:bg-teal-800 active:scale-[0.98]"
          >
            <span>Hiditra</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      </header>

      <main id="fandraisana">
        {/* Hero Section */}
        <section className="mx-auto max-w-6xl px-4 pt-10 pb-12 sm:px-6 sm:pt-14 sm:pb-16 lg:px-8 lg:pt-20 lg:pb-20">
          <div className="mx-auto max-w-3xl text-center">
            <h1
              className="font-bold tracking-tight text-slate-900 leading-[1.12]"
              style={{
                fontSize: 'clamp(1.875rem, 4.2vw, 3.35rem)',
                textWrap: 'balance',
              }}
            >
              Tantano mora foana ny volanao isan&apos;andro ao anaty finday.
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-slate-600">
              Fampiharana mazava sy azo antoka hanarahana ny vola miditra, ny fandaniana isan’andro, ny trosa ary ny tahiry — voatahiry mitokana sy voaaro isaky ny mpanjifa.
            </p>

            {/* Primary & Secondary Action Buttons */}
            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center sm:gap-4">
              <button
                type="button"
                onClick={onGoRegister}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm sm:text-base font-semibold text-white shadow-sm transition-all hover:bg-teal-800 active:scale-[0.99] whitespace-nowrap"
              >
                <span>Hividy / Hangataka kaonty (25 000 Ar)</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={onGoLogin}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm sm:text-base font-semibold text-slate-800 shadow-2xs transition-all hover:border-slate-400 hover:bg-slate-50 active:scale-[0.99] whitespace-nowrap"
              >
                <Lock className="h-4 w-4 text-slate-500 shrink-0" />
                <span>Hiditra (Ho an&apos;ny efa manana kaonty)</span>
              </button>
            </div>
          </div>

          {/* Product Preview Gallery — Authentic App Screenshots */}
          <div id="topi-maso" className="mt-12 sm:mt-14 scroll-mt-20">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
              <div>
                <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                  Jereo ny endriky ny TantanaVola
                </h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  Sary avy ao anatin’ny fampiharana tena izy: tabilao fototra, famintinana miditra sy mivoaka, ary fandaniana.
                </p>
              </div>

              {/* Screen Switcher */}
              <div
                role="tablist"
                aria-label="Safidy sary fampiharana"
                className="grid grid-cols-3 sm:inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 shrink-0"
              >
                {PREVIEW_ITEMS.map((item) => {
                  const isSelected = item.id === activePreview.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setActivePreviewId(item.id)}
                      className={`min-h-[40px] sm:min-h-[38px] rounded-lg px-1.5 sm:px-3.5 py-1.5 text-center text-[10.5px] sm:text-xs font-semibold leading-tight sm:whitespace-nowrap transition-all ${
                        isSelected
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {item.tabLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Large Preview Frame */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 sm:px-5">
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                    {activePreview.title}
                  </p>
                  <p className="text-xs text-slate-600 line-clamp-2 sm:line-clamp-1">
                    {activePreview.caption}
                  </p>
                </div>
                <span className="hidden sm:inline font-mono text-[11px] text-slate-400 shrink-0">
                  tantanavola.netlify.app
                </span>
              </div>

              <div className="bg-slate-100/60 p-2 sm:p-4">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsLightboxOpen(true);
                  }}
                  aria-label={`Hanitatra sy hijery ny sary: ${activePreview.title}`}
                  className="group relative block w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left cursor-zoom-in transition-all hover:border-teal-600/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
                >
                  <img
                    src={activePreview.imageSrc}
                    alt={activePreview.imageAlt}
                    className="block w-full h-auto object-cover object-top"
                    referrerPolicy="no-referrer"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-sm backdrop-blur-xs transition-transform duration-150 group-hover:scale-105"
                  >
                    <ZoomIn className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    <span>Hanalehibe</span>
                  </span>
                </button>
              </div>
            </div>

            {/* Thumbnail Strip (Tablet & Desktop quick overview; Mobile uses the tab switcher above) */}
            <div className="mt-4 hidden sm:grid grid-cols-3 gap-3">
              {PREVIEW_ITEMS.map((item) => {
                const isSelected = item.id === activePreview.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActivePreviewId(item.id)}
                    className={`group text-left rounded-xl border bg-white p-2.5 transition-all ${
                      isSelected
                        ? 'border-teal-700 ring-1 ring-teal-700/20'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="overflow-hidden rounded-lg border border-slate-100 bg-slate-50 aspect-[16/10]">
                      <img
                        src={item.imageSrc}
                        alt={item.imageAlt}
                        className="h-full w-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.01]"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <p className="mt-2.5 text-xs font-semibold text-slate-900">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 leading-snug line-clamp-2">
                      {item.caption}
                    </p>
                  </button>
                );
              })}
            </div>

            <p className="mt-3 text-center text-xs text-slate-500">
              Sary tena izy avy ao anatin’ny fampiharana TantanaVola (ohatra fampisehoana).
            </p>
          </div>
        </section>

        {/* Three Main Benefits */}
        <section
          id="tombontsoa"
          className="border-t border-slate-200 bg-white py-14 sm:py-16 lg:py-20 scroll-mt-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Natao hanamora ny fitantanam-bolanao isan’andro
              </h2>
              <p className="mt-2.5 text-sm sm:text-base text-slate-600 leading-relaxed">
                Izay rehetra ilaina hahafantarana ny tena toe-bolanao ao anaty fitaovana tokana mazava tsara.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3 md:gap-8">
              {BENEFITS.map((benefit) => {
                const Icon = benefit.icon;
                return (
                  <div
                    key={benefit.number}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/50 p-6"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-mono text-xs font-semibold text-teal-800 tracking-wider">
                          {benefit.number}
                        </span>
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-teal-700">
                          <Icon className="h-5 w-5" />
                        </div>
                      </div>
                      <h3 className="mt-5 text-lg font-bold tracking-tight text-slate-900">
                        {benefit.title}
                      </h3>
                      <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                        {benefit.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Persuasive FAQ & Objection-Handling Section */}
        <LandingFaqSection
          onGoRegister={onGoRegister}
          onGoLogin={onGoLogin}
        />

        {/* Final Purchase Conversion Section */}
        <section className="border-t border-slate-200 bg-white py-14 sm:py-16 lg:py-20">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 sm:p-10 text-center">
              <p className="font-mono text-xs font-semibold uppercase tracking-wider text-teal-800">
                25 000 Ar · Fandoavana indray mandeha
              </p>
              <h2
                className="mt-2 text-xl sm:text-3xl font-bold tracking-tight text-slate-900"
                style={{ textWrap: 'balance' }}
              >
                Vonona handamina ny volanao manomboka anio ve ianao?
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base text-slate-600 leading-relaxed">
                Mahazo kaonty manokana voamarina sy tahiry voaaro eo amin’ny lohamilina ianao — tsy misy sarany miverina isam-bolana ary tsy misy dokam-barotra.
              </p>

              <div className="mt-7 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center sm:gap-4">
                <button
                  type="button"
                  onClick={onGoRegister}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm sm:text-base font-semibold text-white shadow-sm transition-all hover:bg-teal-800 active:scale-[0.99] whitespace-nowrap"
                >
                  <span>Hahazo ny kaontiko (25 000 Ar)</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={onGoLogin}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm sm:text-base font-semibold text-slate-800 shadow-2xs transition-all hover:border-slate-400 hover:bg-slate-50 active:scale-[0.99] whitespace-nowrap"
                >
                  <span>Hiditra (Ho an&apos;ny efa manana kaonty)</span>
                </button>
              </div>

              <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
                  <span>Voaaro sy mitokana ny angona isaky ny mpanjifa</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                  <span>Azo ampiasaina amin’ny finday Android, iPhone ary solosaina</span>
                </span>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-slate-50 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <img
              src="/icon.svg"
              alt="TantanaVola"
              className="h-5 w-5 rounded shrink-0"
              referrerPolicy="no-referrer"
            />
            <span className="font-semibold text-slate-800">TantanaVola</span>
            <span>· Fitantanana vola manokana</span>
          </div>
          <p>© {new Date().getFullYear()} TantanaVola. Zo rehetra voatokana.</p>
        </div>
      </footer>

      <ImageLightbox
        isOpen={isLightboxOpen}
        src={activePreview.imageSrc}
        alt={activePreview.imageAlt}
        title={activePreview.title}
        onClose={() => setIsLightboxOpen(false)}
      />
    </div>
  );
};
