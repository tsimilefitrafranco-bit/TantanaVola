import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  Layers,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import {
  FAQ_CATEGORIES,
  FAQ_ITEMS,
  PRODUCT_PAYMENT_MODEL_LABEL,
  PRODUCT_PRICE_LABEL,
  filterFaqItems,
  getCategoryCount,
  getCategoryLabel,
  type FaqCategoryId,
} from '../lib/faqData';

interface LandingFaqSectionProps {
  onGoRegister: () => void;
  onGoLogin: () => void;
}

const CATEGORY_ICONS: Record<
  Exclude<FaqCategoryId, 'all'>,
  React.ComponentType<{ className?: string }>
> = {
  value: Sparkles,
  audience: Users,
  features: Target,
  security_pwa: ShieldCheck,
  purchase: ShoppingBag,
};

export const LandingFaqSection: React.FC<LandingFaqSectionProps> = ({
  onGoRegister,
  onGoLogin,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<FaqCategoryId>('all');
  const [openIds, setOpenIds] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const item of FAQ_ITEMS) {
      if (item.defaultOpen) initial[item.id] = true;
    }
    return initial;
  });

  const visibleItems = useMemo(
    () => filterFaqItems(FAQ_ITEMS, selectedCategory),
    [selectedCategory]
  );

  const activeCategoryMeta = useMemo(
    () => FAQ_CATEGORIES.find((c) => c.id === selectedCategory) ?? null,
    [selectedCategory]
  );

  const handleSelectCategory = (category: FaqCategoryId) => {
    setSelectedCategory(category);
    const nextItems = filterFaqItems(FAQ_ITEMS, category);
    if (nextItems.length > 0) {
      const hasAnyOpen = nextItems.some((item) => openIds[item.id]);
      if (!hasAnyOpen) {
        setOpenIds((prev) => ({ ...prev, [nextItems[0].id]: true }));
      }
    }
  };

  const toggleItem = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section
      id="fanontaniana"
      aria-labelledby="faq-heading"
      className="border-t border-slate-200 bg-slate-50 py-14 sm:py-16 lg:py-20 scroll-mt-16"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10 items-start">
          {/* Left Editorial Conversion & Value Summary Column */}
          <div className="lg:col-span-4 space-y-6">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-wider text-teal-800">
                Fanontaniana matetika · {FAQ_ITEMS.length} valiny mazava
              </p>
              <h2
                id="faq-heading"
                className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-[1.18]"
                style={{ textWrap: 'balance' }}
              >
                Izay rehetra tokony ho fantatrao alohan’ny hividianana TantanaVola
              </h2>
              <p className="mt-3 text-sm sm:text-base leading-relaxed text-slate-600">
                Valiny mazava sy marina momba ny tombontsoa, ny fiasa tena izy, ny fiarovana ny angonao, ary ny fomba hahazoana ny kaontinao anio.
              </p>
            </div>

            {/* Honest Value Offer Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
              <div className="border-b border-slate-100 pb-4">
                <p className="text-xs font-medium text-slate-500">
                  {PRODUCT_PAYMENT_MODEL_LABEL} · Kaonty feno
                </p>
                <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="font-mono text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                    {PRODUCT_PRICE_LABEL}
                  </span>
                  <span className="text-xs font-semibold text-teal-800 whitespace-nowrap">
                    Tsy misy sarany isam-bolana
                  </span>
                </div>
              </div>

              <ul className="space-y-2.5 text-xs sm:text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
                  <span>Tsy misy dokam-barotra na famandrihana miverina</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
                  <span>Vola an-tanana, Mobile Money &amp; banky amin’ny Ariary</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
                  <span>Miasa na tsy misy aterineto aza &amp; tahiry mitokana</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
                  <span>Tatitra PDF, CSV ary dika mitovy tahiry JSON</span>
                </li>
              </ul>

              <div className="pt-1 space-y-2.5">
                <button
                  type="button"
                  onClick={onGoRegister}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-800 active:scale-[0.99] whitespace-nowrap"
                >
                  <span>Hividy TantanaVola izao</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={onGoLogin}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50 whitespace-nowrap"
                >
                  <span>Efa nividy? Hiditra eto</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Interactive Category Navigation + FAQ Accordions */}
          <div className="lg:col-span-8 space-y-5">
            {/* Category Filter Buttons */}
            <div
              role="group"
              aria-label="Sokajy fanontaniana"
              className="grid grid-cols-2 sm:grid-cols-3 gap-2"
            >
              <button
                type="button"
                aria-pressed={selectedCategory === 'all'}
                onClick={() => handleSelectCategory('all')}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${
                  selectedCategory === 'all'
                    ? 'border-teal-700 bg-teal-700 text-white shadow-2xs'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>Rehetra ({getCategoryCount(FAQ_ITEMS, 'all')})</span>
              </button>

              {FAQ_CATEGORIES.map((category) => {
                const Icon = CATEGORY_ICONS[category.id];
                const isSelected = selectedCategory === category.id;
                const count = getCategoryCount(FAQ_ITEMS, category.id);
                return (
                  <button
                    key={category.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleSelectCategory(category.id)}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${
                      isSelected
                        ? 'border-teal-700 bg-teal-700 text-white shadow-2xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="lg:hidden">{category.shortLabel} ({count})</span>
                    <span className="hidden lg:inline text-xs">{category.label} ({count})</span>
                  </button>
                );
              })}
            </div>

            {activeCategoryMeta && (
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs sm:text-sm text-slate-600">
                <span className="font-semibold text-slate-900">
                  {activeCategoryMeta.label}:{' '}
                </span>
                <span>{activeCategoryMeta.description}</span>
              </div>
            )}

            {/* Accordion List */}
            <div className="space-y-3" data-testid="faq-list">
              {visibleItems.map((item, idx) => {
                const isOpen = Boolean(openIds[item.id]);
                const buttonId = `${item.id}-trigger`;
                const panelId = `${item.id}-panel`;
                const Icon = CATEGORY_ICONS[item.category];
                const numberLabel = String(idx + 1).padStart(2, '0');

                return (
                  <div
                    key={item.id}
                    className={`overflow-hidden rounded-2xl border bg-white transition-colors ${
                      isOpen
                        ? 'border-teal-700/45 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <h3 className="m-0">
                      <button
                        id={buttonId}
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => toggleItem(item.id)}
                        className="flex min-h-[56px] w-full items-start justify-between gap-3 px-4 py-4 sm:px-6 sm:py-4.5 text-left transition-colors hover:bg-slate-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-700"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                              isOpen
                                ? 'border-teal-200 bg-teal-50 text-teal-800'
                                : 'border-slate-200 bg-slate-50 text-slate-600'
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <span className="block font-mono text-[11px] font-medium text-slate-500">
                              {numberLabel} · {getCategoryLabel(item.category)}
                            </span>
                            <span className="mt-0.5 block text-sm sm:text-base font-bold leading-snug text-slate-900">
                              {item.question}
                            </span>
                          </div>
                        </div>

                        <ChevronDown
                          aria-hidden="true"
                          className={`mt-1.5 h-5 w-5 shrink-0 text-slate-500 transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-teal-700' : ''
                          }`}
                        />
                      </button>
                    </h3>

                    <div
                      id={panelId}
                      role="region"
                      aria-labelledby={buttonId}
                      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                        isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="border-t border-slate-100 px-4 pt-3.5 pb-5 sm:px-6 sm:pl-[4.25rem] space-y-3 text-sm leading-relaxed text-slate-700">
                          {item.answerParagraphs.map((paragraph, pIdx) => (
                            <p key={pIdx}>{paragraph}</p>
                          ))}

                          {item.highlights && item.highlights.length > 0 && (
                            <ul className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs sm:text-sm text-slate-800">
                              {item.highlights.map((bullet, bIdx) => (
                                <li key={bIdx} className="flex items-start gap-2">
                                  <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
                                  <span>{bullet}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Subtle Conversion Strip Below FAQ Questions */}
            <div className="rounded-2xl border border-teal-200 bg-teal-50/60 p-5 sm:p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-teal-200 bg-white text-teal-700">
                  <HelpCircle className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm sm:text-base font-bold text-slate-900">
                    Mbola misy mampisalasala ve? Manomboha handamina ny volanao anio.
                  </p>
                  <p className="mt-0.5 text-xs sm:text-sm text-slate-700">
                    {PRODUCT_PRICE_LABEL} · {PRODUCT_PAYMENT_MODEL_LABEL} — tsy misy sarany miverina isam-bolana.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onGoRegister}
                className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-800 active:scale-[0.99] whitespace-nowrap"
              >
                <span>Hanomboka handamina ny volako</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
