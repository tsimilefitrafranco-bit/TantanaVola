export type FaqCategoryId =
  | 'all'
  | 'value'
  | 'audience'
  | 'features'
  | 'security_pwa'
  | 'purchase';

export interface FaqCategoryMeta {
  id: Exclude<FaqCategoryId, 'all'>;
  label: string;
  shortLabel: string;
  description: string;
}

export interface FaqItem {
  id: string;
  category: Exclude<FaqCategoryId, 'all'>;
  question: string;
  answerParagraphs: string[];
  highlights?: string[];
  defaultOpen?: boolean;
}

export const PRODUCT_PRICE_LABEL = '25 000 Ar';
export const PRODUCT_PAYMENT_MODEL_LABEL = 'Fandoavana indray mandeha';

export const FAQ_CATEGORIES: FaqCategoryMeta[] = [
  {
    id: 'value',
    label: 'Vidiny sy Tombontsoa',
    shortLabel: 'Vidiny',
    description:
      'Nahoana no mahasoa kokoa ny mividy indray mandeha 25 000 Ar noho ny fitaovana maimaim-poana.',
  },
  {
    id: 'audience',
    label: 'Iza no mahazo tombony?',
    shortLabel: 'Mpampiasa',
    description:
      'Mpiasa karama, mpivarotra, tokantrano, ary izay te hiala amin’ny kajikajy sarotra an-kahie.',
  },
  {
    id: 'features',
    label: 'Asa & Tanjona 3 Volana',
    shortLabel: 'Fiasa',
    description:
      'Fahasamihafan’ny vola azo laniana, trosa, vola horaisina tsotra, tahiry ary fandaminana 3 volana.',
  },
  {
    id: 'security_pwa',
    label: 'Finday, Offline & Fiarovana',
    shortLabel: 'Fiarovana',
    description:
      'Fampiasana tsy misy aterineto, Android/iPhone/solosaina, fitahirizana an-tambajotra sy tatitra.',
  },
  {
    id: 'purchase',
    label: 'Fividianana & Fanombohana',
    shortLabel: 'Fividianana',
    description:
      'Ny dingana mazava hahazoana ny kaontinao sy hanombohana mandamina ny volanao anio.',
  },
];

export const FAQ_ITEMS: FaqItem[] = [
  // 1. VIDINY SY TOMBONY (Value & Comparison)
  {
    id: 'faq-why-buy-vs-free',
    category: 'value',
    defaultOpen: true,
    question:
      'Nahoana no tsara kokoa ny mividy TantanaVola 25 000 Ar toy izay mampiasa fampiharana maimaim-poana?',
    answerParagraphs: [
      'Matetika ny fampiharana maimaim-poana vahiny dia feno dokam-barotra manelingelina, voafetra ny fiasa raha tsy mandoa vola isam-bolana ianao, na tsy mifanaraka amin’ny zava-misy eto Madagasikara (Ariary, Mobile Money, fampisamborana vola, hofan-trano, écolage).',
      'Ny TantanaVola dia namboarina manokana ho an’ny tena filan’ny mpampiasa Malagasy amin’ny teny malagasy madio: mahafantatra avy hatrany ny tena vola azo ampiasaina am-pilaminana izy fa tsy mampifangaro ny vola eo am-pelatanana sy ny vola efa tokony haloana na tahirizina.',
    ],
    highlights: [
      'Tsy misy dokam-barotra (0 publicité) sy tsy misy famerana sarany isam-bolana.',
      'Voaomana mivantana amin’ny Ariary (Ar) sy sokajy fandaniana eto an-toerana.',
      'Mampiavaka mazava ny vola ananana, ny trosa haloana, ny trosa horaisina ary ny tahiry.',
    ],
  },
  {
    id: 'faq-one-time-payment',
    category: 'value',
    question:
      'Misy sarany isam-bolana na famandrihana miafina ve rehefa avy mandoa 25 000 Ar?',
    answerParagraphs: [
      'Tsia. Ny 25 000 Ar dia fandoavana indray mandeha ho an’ny kaontinao manokana. Tsy misy fandoavam-bola miverina isam-bolana na isan-taona takina aminao rehefa tafiditra sy voamarina ny kaontinao.',
      'Rehefa tafapetraka tsara ny kaontinao dia azonao ampiasaina isan’andro handaminana ny vola miditra, ny fandaniana, ny trosa ary ny tahiry mandritra ny fotoana maharitra.',
    ],
  },
  {
    id: 'faq-worth-25000',
    category: 'value',
    question:
      'Tena mendrika ny 25 000 Ar ve izany raha oharina amin’ny fatiantoka rehefa tsy voarindra ny vola?',
    answerParagraphs: [
      'Eritrereto fotsiny ny trosa iray hadino tsy notakiana, ny fandaniana kely miverimberina tsy voamarika, na ny vola tokony handoavana jiro sy hofan-trano nefa voatelina tsy nahy. Indray mandeha monja ny fahadisoana toy izany dia efa mihoatra lavitra noho ny 25 000 Ar.',
      'Ny fividianana TantanaVola indray mandeha dia fampiasam-bola kely mba hahitanao mazava ny vola miditra sy mivoaka isan’andro ka hiarovanao ny kitapom-bolanao.',
    ],
  },
  {
    id: 'faq-no-ads',
    category: 'value',
    question: 'Misy dokam-barotra na varavarankely manelingelina ve ao anatiny?',
    answerParagraphs: [
      'Tsia tanteraka. Tsy misy dokam-barotra na rohy manelingelina ao amin’ny TantanaVola. Rehefa misokatra ny kaontinao dia mifantoka 100% amin’ny volanao sy ny fandaminana ny tetibolanao ny efijery manontolo.',
    ],
  },

  // 2. IZA NO MAHAZO TOMBONTSOA (Audience & Real-world problems)
  {
    id: 'faq-who-is-it-for',
    category: 'audience',
    question:
      'Ho an’iza ity fampiharana ity: mpiasa karama, mpivarotra, sa tokantrano?',
    answerParagraphs: [
      'Natao ho an’izay rehetra mitantana vola eto Madagasikara ny TantanaVola, na olon-tokana, na tokantrano, na mpivarotra sy mpandraharaha madinika.',
    ],
    highlights: [
      'Mpiasa karama: manomana ny hofan-trano, jiro/rano, écolage ary tsy mandany karama alohan’ny faran’ny volana.',
      'Mpivarotra & asa mahaleotena: manavaka ny vola miditra avy amin’ny varotra, ny trosa mbola takiana amin’ny mpanjifa, ary ny trosa haloana amin’ny mpamatsy.',
      'Tokantrano: manara-maso ny sakafo andavanandro, ny adidy amin’ny fianakaviana ary ny tahiry ho an’ny tetikasa manokana.',
    ],
  },
  {
    id: 'faq-easy-to-use',
    category: 'audience',
    question:
      'Sarotra ampiasaina ve ny TantanaVola sa mila mahay kajy na kaonty (comptabilité)?',
    answerParagraphs: [
      'Tsia, tsy mila fahaizana kaonty na Excel mihitsy. Amin’ny teny malagasy tsotra sy mahazatra ny bokotra sy ny sokajy rehetra ao anatiny.',
      'Ampidirinao fotsiny ny tarehimarika sy ny anarana fohy (ohatra: "Karama", "Jiro sy rano", "Trosa tamin’i Solo"), dia ny fampiharana no manao ny kajy rehetra ho anao mandeha ho azy.',
    ],
  },
  {
    id: 'faq-notebook-vs-app',
    category: 'audience',
    question:
      'Tena mahasolo kahie na fitadidiana an-tsaina fotsiny ve ny TantanaVola?',
    answerParagraphs: [
      'Eny, sady mihoatra lavitra noho ny kahie. Ny kahie dia mety ho very, ho rovitra, tsy ho entina rehefa mivoaka, ary mitaky anao hikajy amin’ny kalkilatrisim-bolo isaky ny te hahalala ny ambim-bola.',
      'Ao amin’ny TantanaVola kosa dia voakajy avy hatrany ny totaliny, ny trosa sisa tsy voaloa, ny fampahatsiahivana mialoha ny fe-potoana, ary ny famintinana isam-bolana.',
    ],
  },
  {
    id: 'faq-mobile-money-accounts',
    category: 'audience',
    question:
      'Azoko avahana ve ny vola an-tanana, ny Mobile Money (MVola, Orange Money...) ary ny banky?',
    answerParagraphs: [
      'Eny. Azonao foronina sy arindra ao amin’ny pejy « Vola ananana » ny kaonty maromaro araka izay ampiasainao: Vola an-tanana, Kaonty finday (Mobile Money), ary Kaonty banky.',
      'Misy fiasa « Famindrana vola eo amin’ny kaonty » koa ao raha miala amin’ny banky na Mobile Money mankany amin’ny vola an-tanana ny volanao — ka tsy diso kajy ho toy ny vola miditra na fandaniana vaovao izany.',
    ],
  },

  // 3. ASA & TANJONA 3 VOLANA (Features & 3-Month Plan)
  {
    id: 'faq-safe-spendable',
    category: 'features',
    question:
      'Ahoana no ahafantarako hoe ohatrinona marina ny vola azoko laniana tsy manohina ny adidy?',
    answerParagraphs: [
      'Eo amin’ny tabilao fototra dia manavaka mazava ny « Vola ananana ankehitriny » sy ny « Vola azo ampiasaina am-pilaminana » ny TantanaVola.',
      'Alohan’ny hampisehoany ny vola azo laniana am-pilaminana dia esoriny ho azy aloha ny tahiry efa voatokana, ny fandaniana tsy maintsy atao antomotra (ao anatin’ny 30 andro na efa tara), ary ny trosa maika haloana (ao anatin’ny 14 andro). Amin’izay dia tsy ho tratran’ny tsy fahampiana tampoka ianao.',
    ],
  },
  {
    id: 'faq-debts-receivables-expenses',
    category: 'features',
    question:
      'Ahoana no fanavahany ny trosa, ny vola horaisina tsotra ary ny fandaniana?',
    answerParagraphs: [
      'Tsy mifangaro intsony ny vola tokony hiditra sy ny vola tokony hivoaka:',
    ],
    highlights: [
      'Vola horaisina — Trosa: fanaraha-maso ny vola nampisamborinao na trosan’ny mpanjifa, misy famerenana ampahany/tanteraka sy tantaran’ny fandoavana.',
      'Vola horaisina — Vola raisina tsotra: fanaraha-maso ny karama, vola avy amin’ny varotra, tolotra na tambiny mbola andrasana.',
      'Vola haloavana: fanaraha-maso ny fandaniana nomanina na miverimberina (hofan-trano, jiro, rano, fianarana) sy ny trosa tokony haloanao amin’olon-kafa.',
    ],
  },
  {
    id: 'faq-three-month-plan',
    category: 'features',
    question:
      'Inona no atao hoe "Tanjona 3 volana", ary tena mahatratra fanatsarana hatramin’ny 50% ve?',
    answerParagraphs: [
      'Ao amin’ny fizarana « Tanjona 3 volana » dia misy drafitra mizara dingana telo (Volana 1: Famantarana sy fandraketana; Volana 2: Fandaminana sy famerana fandaniana tsy maika; Volana 3: Fanamafisana tahiry sy famerenana trosa), ahitana asa 13 mazava arahinao maso.',
      'Azonao raiketina ny tarehimarika fanombohana (fototra) mba handrefesana ny fandrosoanao tena izy (tahan’ny fandaminana, tahan’ny tahiry, fandaniana tsy maika). Ny tanjona katsahina dia hatramin’ny 50% amin’ny fanatsarana ny fandaminam-bola ao anatin’ny 3 volana — arakaraka ny fahazotoanao manoratra sy manaraka ny torohevitra isan’andro.',
    ],
  },
  {
    id: 'faq-savings-reminders',
    category: 'features',
    question:
      'Manampy amin’ny fitahirizana vola (Tahiry) sy fampahatsiahivana mialoha ve ny TantanaVola?',
    answerParagraphs: [
      'Eny. Ao amin’ny pejy « Tahiry » dia afaka mamorona tanjona tahiry araka ny filanao ianao (trano, fianaran’ny zanaka, fitaovana, fandraharahana, tahiry vonjy taitra na tetikasa manokana), ary mampiditra na maka vola mifandray mivantana amin’ny kaontinao.',
      'Mamoaka fampahatsiahivana mandeha ho azy koa ny fampiharana mialoha ny fe-potoana (azo amboarina ny isan’ny andro mialoha) sy torohevitra ara-bola manampy anao rehefa misy fandaniana miakatra be na vola tara.',
    ],
  },

  // 4. FINDAY, OFFLINE & FIAROVANA (PWA, Offline, Security, Reports)
  {
    id: 'faq-offline-usage',
    category: 'security_pwa',
    question: 'Mila aterineto foana ve vao afaka mampiasa TantanaVola?',
    answerParagraphs: [
      'Mila aterineto ianao amin’ny fangatahana kaonty, ny fidirana voalohany, ary ny fampifanarahana (sync) ny angona eo amin’ny lohamilina.',
      'Rehefa tafiditra amin’ny kaontinao anefa ianao dia voatahiry eo amin’ny fitaovanao ny fampiharana sy ny angonao: afaka manokatra azy, mijery ny toe-bolanao, ary manoratra vola miditra na fandaniana ianao na dia tsy misy aterineto aza (hatramin’ny 7 andro tsy mila famerenana fidirana). Raha vao miverina ny aterineto dia mifandrindra ho azy ny firaketana rehetra.',
    ],
  },
  {
    id: 'faq-devices-browsers',
    category: 'security_pwa',
    question:
      'Mety amin’ny finday Android, iPhone/iPad ary solosaina ve ity fampiharana ity?',
    answerParagraphs: [
      'Eny. TantanaVola dia fampiharana PWA (Progressive Web App) mandeha tsara amin’ny navigateur maoderina rehetra: Chrome, Edge, Samsung Internet, Firefox ary Safari.',
      'Azonao apetraka mivantana eo amin’ny efijery fandraisan’ny finday Android na iPhone (amin’ny alalan’ny « Add to Home Screen ») na solosaina izy, tsy mibodo toerana be ao anaty fitadidiana nefa miasa toy ny fampiharana mahazatra.',
    ],
  },
  {
    id: 'faq-lost-phone',
    category: 'security_pwa',
    question: 'Ahoana raha very na simba ny findaiko — ho very ve ny angoko?',
    answerParagraphs: [
      'Tsia, tsy ho very ny angonao voatahiry tamin’ny lohamilina. Ny kaonty tsirairay dia manana tahiry mitokana ao amin’ny lohamilina TantanaVola rehefa nifandrindra (sync) tsara.',
      'Raha manova finday ianao na mampiasa solosaina vaovao dia midira fotsiny amin’ny mailaka sy ny teny miafinao dia hiverina ao ny angonao. Azonao sintonina koa ny dika mitovy tahiry (JSON) ao amin’ny Fandrindrana ho fiarovana fanampiny.',
    ],
  },
  {
    id: 'faq-security-privacy',
    category: 'security_pwa',
    question:
      'Azo antoka sy voaro tsy ho hitan’olon-kafa ve ny mombamomba ny volako?',
    answerParagraphs: [
      'Eny. Mitokana tanteraka ny kaonty sy ny angon’ny mpanjifa tsirairay eo amin’ny lohamilina, voaaro amin’ny fidirana manokana sy teny miafina.',
      'Ankoatra izay dia afaka manampy « Kaody hidy fanampiny eo amin’ny fitaovana » (PIN) ianao ao amin’ny pejy Fandrindrana mba tsy ho azon’ny olona mindrana ny findainao sokafana mora ny angon-bolanao.',
    ],
  },
  {
    id: 'faq-export-reports',
    category: 'security_pwa',
    question:
      'Afaka misintona tatitra PDF na rakitra azo sokafana amin’ny Excel ve aho?',
    answerParagraphs: [
      'Eny. Ao amin’ny pejy « Tatitra » dia azonao sintonina amin’ny tsindry iray ny tatitra PDF (famintinana ara-bola sy tantaran’ny hetsika farany) mba hotehirizina na hatonta.',
      'Azonao sintonina ihany koa ny rakitra CSV (misy endrika UTF-8 mety tsara amin’ny tarehin-tsoratra malagasy ao amin’ny Excel sy LibreOffice), ary misy fanondranana/famerenana tahiry JSON ao amin’ny Fandrindrana.',
    ],
  },

  // 5. FIVIDIANANA & FANOMBOHANA (Purchase & Activation Flow)
  {
    id: 'faq-how-to-buy',
    category: 'purchase',
    question:
      'Ahoana ny fomba fividianana sy fanombohana mampiasa ny TantanaVola (25 000 Ar)?',
    answerParagraphs: [
      'Tsotra sy mazava ny dingana telo hanokafana ny kaontinao manokana:',
    ],
    highlights: [
      '1. Tsindrio ny bokotra « Hividy / Hangataka kaonty » eto amin’ity pejy ity ary fenoy ny anarana feno, ny mailaka, ary ny teny miafina tianao.',
      '2. Raha tamin’ny alalan’ny mpivarotra mpiara-miasa no nividiananao azy dia ampidiro ny kaodin’ny mpivarotra; raha nividy mivantana ianao dia avelao ho foana izany.',
      '3. Rehefa voamarina ny fandoavana 25 000 Ar sy ankatoavin’ny mpitantana TantanaVola ny fangatahana dia misokatra avy hatrany ny kaontinao ary afaka miditra sy manomboka ianao.',
    ],
  },
  {
    id: 'faq-seller-code',
    category: 'purchase',
    question: 'Tsy maintsy manana kaodin’ny mpivarotra ve vao afaka mangataka kaonty?',
    answerParagraphs: [
      'Tsia, tsy voatery mihitsy. Raha nisy mpivarotra nanampy sy nanoro hevitra anao dia ampidiro ao amin’ny fangatahana ny kaodiny. Fa raha nahita sy te hividy mivantana ny TantanaVola ianao dia avelao ho foana fotsiny io faritra io dia alefaso ny fangatahanao.',
    ],
  },
  {
    id: 'faq-start-today',
    category: 'purchase',
    question: 'Nahoana no tsara ny manomboka handamina ny volanao anio fa tsy rahampitso?',
    answerParagraphs: [
      'Isaky ny andro mandalo tsy misy fanaraha-maso dia misy vola kely mivoaka tsy tsikaritra, adidy manakaiky tsy voatsinjo, na trosa tsy voarakitra. Arakaraka ny anombohanao aloha no ahalalanao haingana ny tena toe-bolanao.',
      'Amin’ny fandoavana indray mandeha 25 000 Ar dia manana fitaovana mazava, tsy misy dokam-barotra, ary natao ho anao ianao hanombohana fandaminana vaovao manomboka anio.',
    ],
  },
];

export function filterFaqItems(
  items: FaqItem[],
  category: FaqCategoryId
): FaqItem[] {
  if (category === 'all') return items;
  return items.filter((item) => item.category === category);
}

export function getCategoryCount(
  items: FaqItem[],
  category: FaqCategoryId
): number {
  return filterFaqItems(items, category).length;
}

export function getCategoryLabel(category: Exclude<FaqCategoryId, 'all'>): string {
  return FAQ_CATEGORIES.find((c) => c.id === category)?.label ?? category;
}
