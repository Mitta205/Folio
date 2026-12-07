import {
  CustomFontAsset,
  FontAuditEntry,
  FontResolutionStatus,
  PdfFontDescriptorInfo,
  PdfFontFamily,
  SimilarFontSuggestion,
  StudioDocument,
  TextBlock,
  fontFamilyToCss,
} from '../types/pdf';

/**
 * Open-source Google Fonts that Folio can load dynamically in-browser
 * whenever a PDF references them directly or when used as a similar-font match.
 */
const DIRECT_GOOGLE_FONTS: Record<string, string> = {
  roboto: 'Roboto',
  'roboto condensed': 'Roboto Condensed',
  'roboto slab': 'Roboto Slab',
  'roboto mono': 'Roboto Mono',
  'open sans': 'Open Sans',
  lato: 'Lato',
  montserrat: 'Montserrat',
  inter: 'Inter',
  poppins: 'Poppins',
  'source sans pro': 'Source Sans 3',
  'source sans 3': 'Source Sans 3',
  'source serif pro': 'Source Serif 4',
  'source serif 4': 'Source Serif 4',
  'source code pro': 'Source Code Pro',
  merriweather: 'Merriweather',
  lora: 'Lora',
  'playfair display': 'Playfair Display',
  'eb garamond': 'EB Garamond',
  'cormorant garamond': 'Cormorant Garamond',
  'pt sans': 'PT Sans',
  'pt serif': 'PT Serif',
  'pt mono': 'PT Mono',
  'libre baskerville': 'Libre Baskerville',
  'libre franklin': 'Libre Franklin',
  'fira sans': 'Fira Sans',
  'fira code': 'Fira Code',
  'fira mono': 'Fira Mono',
  'jetbrains mono': 'JetBrains Mono',
  'ibm plex sans': 'IBM Plex Sans',
  'ibm plex serif': 'IBM Plex Serif',
  'ibm plex mono': 'IBM Plex Mono',
  nunito: 'Nunito',
  'nunito sans': 'Nunito Sans',
  raleway: 'Raleway',
  oswald: 'Oswald',
  'work sans': 'Work Sans',
  'dm sans': 'DM Sans',
  'dm serif display': 'DM Serif Display',
  'dm mono': 'DM Mono',
  'plus jakarta sans': 'Plus Jakarta Sans',
  'crimson pro': 'Crimson Pro',
  'crimson text': 'Crimson Text',
  bitter: 'Bitter',
  arvo: 'Arvo',
  rubik: 'Rubik',
  ubuntu: 'Ubuntu',
  'ubuntu mono': 'Ubuntu Mono',
  'noto sans': 'Noto Sans',
  'noto serif': 'Noto Serif',
  'noto sans mono': 'Noto Sans Mono',
  'space grotesk': 'Space Grotesk',
  'space mono': 'Space Mono',
  manrope: 'Manrope',
  outfit: 'Outfit',
  jost: 'Jost',
  barlow: 'Barlow',
  'barlow condensed': 'Barlow Condensed',
  mulish: 'Mulish',
  archivo: 'Archivo',
  'archivo narrow': 'Archivo Narrow',
  karla: 'Karla',
  arimo: 'Arimo',
  tinos: 'Tinos',
  cousine: 'Cousine',
  carlito: 'Carlito',
  caladea: 'Caladea',
  gelasio: 'Gelasio',
  'spectral': 'Spectral',
  'newsreader': 'Newsreader',
  'fraunces': 'Fraunces',
  'figtree': 'Figtree',
  'albert sans': 'Albert Sans',
  'lexend': 'Lexend',
  'sora': 'Sora',
  'syne': 'Syne',
  'quicksand': 'Quicksand',
  'josefin sans': 'Josefin Sans',
  'titillium web': 'Titillium Web',
  'exo 2': 'Exo 2',
  'cabin': 'Cabin',
  'hind': 'Hind',
  'heebo': 'Heebo',
  'assistant': 'Assistant',
  'overpass': 'Overpass',
  'public sans': 'Public Sans',
  'red hat display': 'Red Hat Display',
  'red hat text': 'Red Hat Text',
  'be vietnam pro': 'Be Vietnam Pro',
  'inconsolata': 'Inconsolata',
  'caveat': 'Caveat',
  'dancing script': 'Dancing Script',
  'pacifico': 'Pacifico',
  'bodoni moda': 'Bodoni Moda',
  'cinzel': 'Cinzel',
  'alegreya': 'Alegreya',
  'alegreya sans': 'Alegreya Sans',
  'vollkorn': 'Vollkorn',
  'cardo': 'Cardo',
  'domine': 'Domine',
};

/**
 * Curated similar-font recommendations (2-3 ranked open-source Google Fonts)
 * for 90+ common proprietary, Office, Apple, Adobe, Design, and LaTeX PDF fonts.
 */
const SIMILAR_FONT_DB: Record<string, SimilarFontSuggestion[]> = {
  // Microsoft Office & Windows Core
  calibri: [
    { family: 'Carlito', reason: 'Exact metric-compatible clone of Calibri' },
    { family: 'Lato', reason: 'Warm humanist sans with similar proportions' },
    { family: 'Source Sans 3', reason: 'Clean office-grade sans-serif' },
  ],
  cambria: [
    { family: 'Caladea', reason: 'Exact metric-compatible clone of Cambria' },
    { family: 'Source Serif 4', reason: 'Sturdy document serif with clear numerals' },
    { family: 'Merriweather', reason: 'High-legibility contemporary serif' },
  ],
  aptos: [
    { family: 'Inter', reason: 'Clean neo-grotesque matching Aptos spacing' },
    { family: 'DM Sans', reason: 'Friendly modern sans-serif proportions' },
    { family: 'IBM Plex Sans', reason: 'Neutral corporate document sans' },
  ],
  'aptos display': [
    { family: 'Plus Jakarta Sans', reason: 'Crisp geometric display proportions' },
    { family: 'Inter', reason: 'Balanced headline grotesk' },
    { family: 'Outfit', reason: 'Clean modern display sans' },
  ],
  'aptos serif': [
    { family: 'Source Serif 4', reason: 'Modern editorial document serif' },
    { family: 'Newsreader', reason: 'Refined report and book serif' },
  ],
  'segoe ui': [
    { family: 'Open Sans', reason: 'Closest humanist UI sans-serif match' },
    { family: 'Inter', reason: 'Crisp modern interface sans' },
    { family: 'Noto Sans', reason: 'Wide Unicode coverage humanist sans' },
  ],
  arial: [
    { family: 'Arimo', reason: 'Exact metric-compatible match for Arial' },
    { family: 'Inter', reason: 'Modern neo-grotesque alternative' },
    { family: 'Public Sans', reason: 'Clean neutral sans-serif' },
  ],
  'arial narrow': [
    { family: 'Archivo Narrow', reason: 'Condensed grotesque matching Arial Narrow' },
    { family: 'Roboto Condensed', reason: 'Compact narrow sans-serif' },
  ],
  'times new roman': [
    { family: 'Tinos', reason: 'Exact metric-compatible match for Times New Roman' },
    { family: 'Source Serif 4', reason: 'Refined print-grade serif' },
    { family: 'Libre Baskerville', reason: 'Classic formal serif' },
  ],
  'courier new': [
    { family: 'Cousine', reason: 'Exact metric-compatible match for Courier New' },
    { family: 'IBM Plex Mono', reason: 'Crisp technical monospace' },
  ],
  verdana: [
    { family: 'Open Sans', reason: 'Wide aperture humanist sans like Verdana' },
    { family: 'Lato', reason: 'Clear, open-counter sans-serif' },
    { family: 'Noto Sans', reason: 'Generous x-height legibility' },
  ],
  tahoma: [
    { family: 'Open Sans', reason: 'Compact humanist sans matching Tahoma' },
    { family: 'PT Sans', reason: 'Tight, crisp UI and table sans' },
  ],
  'trebuchet ms': [
    { family: 'Fira Sans', reason: 'Humanist sans with distinctive curves' },
    { family: 'Cabin', reason: 'Friendly humanist proportions' },
  ],
  georgia: [
    { family: 'Gelasio', reason: 'Metric-compatible match designed for Georgia' },
    { family: 'Lora', reason: 'Warm editorial serif' },
    { family: 'Merriweather', reason: 'Sturdy screen and print serif' },
  ],
  consolas: [
    { family: 'IBM Plex Mono', reason: 'Clean developer monospace matching Consolas' },
    { family: 'JetBrains Mono', reason: 'High-clarity code monospace' },
    { family: 'Inconsolata', reason: 'Humanist monospace inspired by Consolas' },
  ],
  'century gothic': [
    { family: 'Jost', reason: 'Pure geometric sans matching Century Gothic' },
    { family: 'Outfit', reason: 'Clean circular geometric counters' },
    { family: 'Montserrat', reason: 'Geometric display & body sans' },
  ],
  'franklin gothic': [
    { family: 'Libre Franklin', reason: 'Direct open-source revival of Franklin Gothic' },
    { family: 'Archivo', reason: 'Strong American grotesque' },
  ],
  'book antiqua': [
    { family: 'Crimson Pro', reason: 'Renaissance old-style serif like Palatino/Book Antiqua' },
    { family: 'EB Garamond', reason: 'Classical book serif' },
  ],
  'lucida sans': [
    { family: 'Noto Sans', reason: 'Clear humanist sans with tall x-height' },
    { family: 'Fira Sans', reason: 'Legible technical humanist sans' },
  ],
  'lucida console': [
    { family: 'Source Code Pro', reason: 'Wide, clear monospace' },
    { family: 'IBM Plex Mono', reason: 'Crisp technical monospace' },
  ],
  'comic sans ms': [
    { family: 'Quicksand', reason: 'Friendly rounded casual sans' },
    { family: 'Caveat', reason: 'Informal handwritten style' },
  ],

  // Apple / macOS Fonts
  'sf pro': [
    { family: 'Inter', reason: 'Closest neo-grotesque match for Apple SF Pro' },
    { family: 'DM Sans', reason: 'Clean Apple-style UI geometry' },
    { family: 'Plus Jakarta Sans', reason: 'Modern crisp display & UI sans' },
  ],
  'sf pro display': [
    { family: 'Inter', reason: 'Tight, crisp neo-grotesque display match' },
    { family: 'Plus Jakarta Sans', reason: 'Clean contemporary display sans' },
  ],
  'sf pro text': [
    { family: 'Inter', reason: 'Optical body-text match for SF Pro Text' },
    { family: 'IBM Plex Sans', reason: 'Highly legible body sans' },
  ],
  'sf mono': [
    { family: 'JetBrains Mono', reason: 'Clean modern monospace like SF Mono' },
    { family: 'IBM Plex Mono', reason: 'Balanced technical monospace' },
  ],
  'helvetica neue': [
    { family: 'Inter', reason: 'Modern neo-grotesque matching Helvetica Neue' },
    { family: 'Arimo', reason: 'Metric-compatible Helvetica match' },
    { family: 'Public Sans', reason: 'Clean Swiss neo-grotesque' },
  ],
  'neue haas grotesk': [
    { family: 'Inter', reason: 'Swiss neo-grotesque proportions' },
    { family: 'Arimo', reason: 'Metric-compatible Helvetica family' },
  ],
  avenir: [
    { family: 'Nunito Sans', reason: 'Warm geometric-humanist match for Avenir' },
    { family: 'Plus Jakarta Sans', reason: 'Refined geometric sans' },
    { family: 'Outfit', reason: 'Balanced modern geometric sans' },
  ],
  'avenir next': [
    { family: 'Plus Jakarta Sans', reason: 'Refined geometric proportions like Avenir Next' },
    { family: 'Nunito Sans', reason: 'Clean geometric-humanist body sans' },
    { family: 'DM Sans', reason: 'Low-contrast geometric sans' },
  ],
  futura: [
    { family: 'Jost', reason: 'Designed directly in the Futura geometric tradition' },
    { family: 'Outfit', reason: 'Clean modern geometric sans' },
    { family: 'Montserrat', reason: 'Popular geometric display & text match' },
  ],
  'gill sans': [
    { family: 'Lato', reason: 'Humanist sans matching Gill Sans warmth' },
    { family: 'Cabin', reason: 'Inspired directly by Gill Sans' },
  ],
  optima: [
    { family: 'Albert Sans', reason: 'Clean modern sans with subtle elegance' },
    { family: 'DM Sans', reason: 'Refined low-contrast sans' },
  ],
  baskerville: [
    { family: 'Libre Baskerville', reason: 'Direct open-source Baskerville revival' },
    { family: 'Crimson Pro', reason: 'Refined transitional/old-style serif' },
  ],
  palatino: [
    { family: 'Crimson Pro', reason: 'Calligraphic Renaissance serif matching Palatino' },
    { family: 'EB Garamond', reason: 'Classic editorial book serif' },
    { family: 'Lora', reason: 'Warm contemporary book serif' },
  ],
  didot: [
    { family: 'Bodoni Moda', reason: 'High-contrast modern Didone serif' },
    { family: 'Playfair Display', reason: 'Editorial high-contrast display serif' },
  ],
  bodoni: [
    { family: 'Bodoni Moda', reason: 'Authentic open-source Bodoni revival' },
    { family: 'Playfair Display', reason: 'High-contrast luxury serif' },
  ],
  menlo: [
    { family: 'IBM Plex Mono', reason: 'Crisp coding monospace like Menlo' },
    { family: 'Source Code Pro', reason: 'Clean balanced monospace' },
  ],
  monaco: [
    { family: 'Fira Mono', reason: 'Distinctive developer monospace' },
    { family: 'Inconsolata', reason: 'Crisp narrow monospace' },
  ],

  // Adobe, Brand & Editorial Design Fonts
  'myriad pro': [
    { family: 'Source Sans 3', reason: 'Adobe open-source humanist sans closest to Myriad Pro' },
    { family: 'PT Sans', reason: 'Clean humanist sans with matching weight' },
    { family: 'Open Sans', reason: 'Friendly open-aperture sans' },
  ],
  'minion pro': [
    { family: 'Crimson Pro', reason: 'Classical book serif closely matching Minion Pro' },
    { family: 'Source Serif 4', reason: 'Adobe open-source editorial serif' },
    { family: 'EB Garamond', reason: 'Refined old-style print serif' },
  ],
  'acumin pro': [
    { family: 'Inter', reason: 'Versatile neo-grotesque matching Acumin Pro' },
    { family: 'Work Sans', reason: 'Balanced grotesque proportions' },
  ],
  'proxima nova': [
    { family: 'Montserrat', reason: 'Closest geometric-modern sans to Proxima Nova' },
    { family: 'Nunito Sans', reason: 'Clean body-text Proxima Nova alternative' },
    { family: 'Plus Jakarta Sans', reason: 'Modern geometric brand sans' },
  ],
  gotham: [
    { family: 'Montserrat', reason: 'Classic open-source geometric match for Gotham' },
    { family: 'Plus Jakarta Sans', reason: 'Clean modern geometric sans' },
    { family: 'Work Sans', reason: 'Sturdy architectural sans' },
  ],
  circular: [
    { family: 'DM Sans', reason: 'Closest geometric match to Circular Std' },
    { family: 'Plus Jakarta Sans', reason: 'Friendly modern geometric sans' },
    { family: 'Figtree', reason: 'Warm geometric product sans' },
  ],
  'brandon grotesque': [
    { family: 'Josefin Sans', reason: 'Geometric sans with vintage warmth' },
    { family: 'Jost', reason: 'Clean geometric proportions' },
    { family: 'Outfit', reason: 'Modern rounded geometric sans' },
  ],
  'aktiv grotesk': [
    { family: 'Inter', reason: 'Neutral neo-grotesque matching Aktiv Grotesk' },
    { family: 'Public Sans', reason: 'Swiss-style utilitarian sans' },
  ],
  din: [
    { family: 'Barlow', reason: 'DIN-inspired industrial grotesque' },
    { family: 'Oswald', reason: 'Condensed DIN-style display sans' },
    { family: 'Archivo', reason: 'Technical grotesque sans' },
  ],
  'din pro': [
    { family: 'Barlow', reason: 'Closest open-source match to DIN Pro' },
    { family: 'Barlow Condensed', reason: 'Condensed DIN Pro alternative' },
    { family: 'Space Grotesk', reason: 'Technical geometric sans' },
  ],
  'trade gothic': [
    { family: 'Archivo', reason: 'American grotesque matching Trade Gothic' },
    { family: 'Libre Franklin', reason: 'Editorial grotesque sans' },
  ],
  univers: [
    { family: 'IBM Plex Sans', reason: 'Structured Swiss grotesque matching Univers' },
    { family: 'Inter', reason: 'Neutral neo-grotesque' },
  ],
  frutiger: [
    { family: 'Source Sans 3', reason: 'Humanist signage & document sans like Frutiger' },
    { family: 'Hind', reason: 'Clear humanist proportions' },
    { family: 'Open Sans', reason: 'High-clarity humanist sans' },
  ],
  garamond: [
    { family: 'EB Garamond', reason: 'Faithful open-source Garamond revival' },
    { family: 'Cormorant Garamond', reason: 'Elegant display Garamond' },
    { family: 'Crimson Pro', reason: 'Crisp old-style print serif' },
  ],
  'adobe garamond': [
    { family: 'EB Garamond', reason: 'Closest open-source Adobe Garamond match' },
    { family: 'Crimson Pro', reason: 'Balanced book serif' },
  ],
  caslon: [
    { family: 'Libre Baskerville', reason: 'Classic book serif with similar presence' },
    { family: 'EB Garamond', reason: 'Traditional old-style print serif' },
  ],
  sabon: [
    { family: 'EB Garamond', reason: 'Garamond-lineage editorial serif matching Sabon' },
    { family: 'Spectral', reason: 'Refined publishing serif' },
  ],
  rockwell: [
    { family: 'Arvo', reason: 'Geometric slab-serif matching Rockwell' },
    { family: 'Roboto Slab', reason: 'Clean modern slab-serif' },
  ],
  museo: [
    { family: 'Bitter', reason: 'Contemporary slab-serif with warm curves' },
    { family: 'Arvo', reason: 'Geometric slab-serif' },
  ],
  'museo sans': [
    { family: 'Nunito Sans', reason: 'Clean geometric-humanist sans like Museo Sans' },
    { family: 'Work Sans', reason: 'Sturdy modern sans' },
  ],
  gilroy: [
    { family: 'Plus Jakarta Sans', reason: 'Modern geometric sans matching Gilroy' },
    { family: 'Outfit', reason: 'Clean geometric counters' },
    { family: 'Poppins', reason: 'Crisp geometric sans' },
  ],
  'sofia pro': [
    { family: 'Poppins', reason: 'Circular geometric sans matching Sofia Pro' },
    { family: 'DM Sans', reason: 'Clean friendly geometric sans' },
  ],
  graphik: [
    { family: 'Inter', reason: 'Minimalist Swiss grotesque like Graphik' },
    { family: 'DM Sans', reason: 'Clean editorial sans' },
  ],
  'gt america': [
    { family: 'Inter', reason: 'Crisp American-Swiss grotesque' },
    { family: 'Archivo', reason: 'Versatile grotesque sans' },
  ],
  satoshi: [
    { family: 'Plus Jakarta Sans', reason: 'Modern geometric grotesque like Satoshi' },
    { family: 'Sora', reason: 'Tech-forward geometric sans' },
  ],
  geist: [
    { family: 'Inter', reason: 'Clean Swiss neo-grotesque matching Geist' },
    { family: 'IBM Plex Sans', reason: 'Precision UI sans' },
  ],
  'akzidenz grotesk': [
    { family: 'Archivo', reason: 'Classic grotesque matching Akzidenz-Grotesk' },
    { family: 'Inter', reason: 'Clean neo-grotesque' },
  ],
  eurostile: [
    { family: 'Exo 2', reason: 'Futuristic squared-geometric sans like Eurostile' },
    { family: 'Space Grotesk', reason: 'Technical geometric sans' },
  ],
  copperplate: [
    { family: 'Cinzel', reason: 'Engraved classical display capitals' },
    { family: 'Playfair Display', reason: 'Formal display serif' },
  ],

  // LaTeX, Linux & Open-Office PDFs
  'computer modern': [
    { family: 'EB Garamond', reason: 'Academic book serif closest to Computer Modern' },
    { family: 'Crimson Pro', reason: 'Crisp scholarly serif' },
    { family: 'Libre Baskerville', reason: 'Formal publication serif' },
  ],
  'latin modern': [
    { family: 'EB Garamond', reason: 'Scholarly serif matching Latin Modern' },
    { family: 'Cardo', reason: 'Classic academic publishing serif' },
  ],
  'nimbus sans': [
    { family: 'Arimo', reason: 'Metric-compatible Helvetica/Nimbus Sans clone' },
    { family: 'Inter', reason: 'Clean neutral sans-serif' },
  ],
  'nimbus roman': [
    { family: 'Tinos', reason: 'Metric-compatible Times/Nimbus Roman clone' },
    { family: 'Source Serif 4', reason: 'Refined publication serif' },
  ],
  'liberation sans': [
    { family: 'Arimo', reason: 'Exact metric match for Liberation Sans / Arial' },
    { family: 'Inter', reason: 'Clean neutral sans' },
  ],
  'liberation serif': [
    { family: 'Tinos', reason: 'Exact metric match for Liberation Serif / Times' },
    { family: 'Source Serif 4', reason: 'Refined print serif' },
  ],
  'liberation mono': [
    { family: 'Cousine', reason: 'Exact metric match for Liberation Mono' },
    { family: 'IBM Plex Mono', reason: 'Crisp monospace' },
  ],
  'dejavu sans': [
    { family: 'Open Sans', reason: 'Wide-legibility humanist sans like DejaVu Sans' },
    { family: 'Noto Sans', reason: 'Broad Unicode humanist sans' },
  ],
  'dejavu serif': [
    { family: 'Merriweather', reason: 'Sturdy high-x-height serif like DejaVu Serif' },
    { family: 'Source Serif 4', reason: 'Clear editorial serif' },
  ],
  'dejavu sans mono': [
    { family: 'IBM Plex Mono', reason: 'Clean technical monospace' },
    { family: 'Source Code Pro', reason: 'Legible code monospace' },
  ],
};

const PDF_STANDARD_FAMILIES: Record<string, { canonical: string; category: PdfFontFamily }> = {
  helvetica: { canonical: 'Helvetica', category: 'sans' },
  times: { canonical: 'Times Roman', category: 'serif' },
  'times roman': { canonical: 'Times Roman', category: 'serif' },
  courier: { canonical: 'Courier', category: 'mono' },
};

const POSTSCRIPT_ALIASES: Record<string, string> = {
  timesnewromanpsmt: 'Times New Roman',
  timesnewromanps: 'Times New Roman',
  timesnewroman: 'Times New Roman',
  timesroman: 'Times Roman',
  arialmt: 'Arial',
  arialunicode: 'Arial',
  arialunicodems: 'Arial',
  arialnarrow: 'Arial Narrow',
  couriernewpsmt: 'Courier New',
  couriernew: 'Courier New',
  helveticaneue: 'Helvetica Neue',
  helveticaneueltpro: 'Helvetica Neue',
  helveticaneueltstd: 'Helvetica Neue',
  neuehaasgrotesk: 'Neue Haas Grotesk',
  neuehaasgroteskdisplay: 'Neue Haas Grotesk',
  neuehaasgrotesktext: 'Neue Haas Grotesk',
  minionpro: 'Minion Pro',
  myriadpro: 'Myriad Pro',
  acuminpro: 'Acumin Pro',
  proximanova: 'Proxima Nova',
  avenirnext: 'Avenir Next',
  avenirnextltpro: 'Avenir Next',
  brandongrotesque: 'Brandon Grotesque',
  aktivgrotesk: 'Aktiv Grotesk',
  tradegothic: 'Trade Gothic',
  tradegothicltstd: 'Trade Gothic',
  akzidenzgrotesk: 'Akzidenz Grotesk',
  dinpro: 'DIN Pro',
  ffdin: 'DIN Pro',
  circularstd: 'Circular',
  sofiapro: 'Sofia Pro',
  gtamerica: 'GT America',
  museosans: 'Museo Sans',
  segoeui: 'Segoe UI',
  aptosdisplay: 'Aptos Display',
  aptosserif: 'Aptos Serif',
  sfpro: 'SF Pro',
  sfprodisplay: 'SF Pro Display',
  sfprotext: 'SF Pro Text',
  sfmono: 'SF Mono',
  centurygothic: 'Century Gothic',
  franklingothic: 'Franklin Gothic',
  bookantiqua: 'Book Antiqua',
  lucidasans: 'Lucida Sans',
  lucidaconsole: 'Lucida Console',
  trebuchetms: 'Trebuchet MS',
  comicsansms: 'Comic Sans MS',
  opensans: 'Open Sans',
  sourcesanspro: 'Source Sans Pro',
  sourcesans3: 'Source Sans 3',
  sourceserifpro: 'Source Serif Pro',
  sourceserif4: 'Source Serif 4',
  sourcecodepro: 'Source Code Pro',
  ebgaramond: 'EB Garamond',
  cormorantgaramond: 'Cormorant Garamond',
  adobegaramondpro: 'Adobe Garamond',
  adobegaramond: 'Adobe Garamond',
  garamondpremrpro: 'Adobe Garamond',
  playfairdisplay: 'Playfair Display',
  ibmplexsans: 'IBM Plex Sans',
  ibmplexserif: 'IBM Plex Serif',
  ibmplexmono: 'IBM Plex Mono',
  jetbrainsmono: 'JetBrains Mono',
  plusjakartasans: 'Plus Jakarta Sans',
  dmsans: 'DM Sans',
  dmserifdisplay: 'DM Serif Display',
  dmmono: 'DM Mono',
  worksans: 'Work Sans',
  librebaskerville: 'Libre Baskerville',
  librefranklin: 'Libre Franklin',
  notosans: 'Noto Sans',
  notoserif: 'Noto Serif',
  ptsans: 'PT Sans',
  ptserif: 'PT Serif',
  ptmono: 'PT Mono',
  firasans: 'Fira Sans',
  firacode: 'Fira Code',
  firamono: 'Fira Mono',
  gillsans: 'Gill Sans',
  palatinolinotype: 'Palatino',
  palatino: 'Palatino',
  nimbussanl: 'Nimbus Sans',
  nimbussans: 'Nimbus Sans',
  nimbusromno9l: 'Nimbus Roman',
  nimbusroman: 'Nimbus Roman',
  liberationsans: 'Liberation Sans',
  liberationserif: 'Liberation Serif',
  liberationmono: 'Liberation Mono',
  dejavusans: 'DejaVu Sans',
  dejavuserif: 'DejaVu Serif',
  dejavusansmono: 'DejaVu Sans Mono',
  cmr10: 'Computer Modern',
  cmr12: 'Computer Modern',
  cmbx10: 'Computer Modern',
  cmbx12: 'Computer Modern',
  cmti10: 'Computer Modern',
  cmss10: 'Computer Modern',
  lmroman10: 'Latin Modern',
  lmroman12: 'Latin Modern',
  lmsans10: 'Latin Modern',
  robotocondensed: 'Roboto Condensed',
  robotoslab: 'Roboto Slab',
  robotomono: 'Roboto Mono',
  nunitosans: 'Nunito Sans',
  spacegrotesk: 'Space Grotesk',
  barlowcondensed: 'Barlow Condensed',
  archivonarrow: 'Archivo Narrow',
  crimsonpro: 'Crimson Pro',
  crimsontext: 'Crimson Text',
  bodonimoda: 'Bodoni Moda',
  alegreyasans: 'Alegreya Sans',
  titilliumweb: 'Titillium Web',
  redhatdisplay: 'Red Hat Display',
  redhattext: 'Red Hat Text',
  publicsans: 'Public Sans',
  bevietnampro: 'Be Vietnam Pro',
};

const loadedGoogleFonts = new Set<string>();
const registeredCustomFontIds = new Set<string>();
const systemFontCheckCache = new Map<string, boolean>();

export interface ParsedPdfFont {
  rawName: string;
  canonicalFamily: string;
  fallbackCategory: PdfFontFamily;
  bold: boolean;
  italic: boolean;
  isPdfStandard: boolean;
}

export function inferCategoryFromName(
  name: string,
  descriptor?: PdfFontDescriptorInfo
): PdfFontFamily {
  if (descriptor?.isMonospace) return 'mono';
  if (descriptor?.isSerif) return 'serif';

  const lower = name.toLowerCase();
  if (
    lower.includes('courier') ||
    lower.includes('mono') ||
    lower.includes('consolas') ||
    lower.includes('menlo') ||
    lower.includes('monaco') ||
    lower.includes('code') ||
    lower.includes('cousine') ||
    lower.includes('inconsolata') ||
    lower.includes('typewriter') ||
    lower.includes('console')
  ) {
    return 'mono';
  }
  if (
    lower.includes('times') ||
    lower.includes('serif') ||
    lower.includes('georgia') ||
    lower.includes('garamond') ||
    lower.includes('palatino') ||
    lower.includes('cambria') ||
    lower.includes('baskerville') ||
    lower.includes('minion') ||
    lower.includes('merriweather') ||
    lower.includes('lora') ||
    lower.includes('playfair') ||
    lower.includes('crimson') ||
    lower.includes('tinos') ||
    lower.includes('caladea') ||
    lower.includes('bitter') ||
    lower.includes('bodoni') ||
    lower.includes('didot') ||
    lower.includes('caslon') ||
    lower.includes('sabon') ||
    lower.includes('rockwell') ||
    lower.includes('antiqua') ||
    lower.includes('roman') ||
    lower.includes('slab') ||
    lower.includes('computer modern') ||
    lower.includes('latin modern') ||
    lower.includes('spectral') ||
    lower.includes('vollkorn') ||
    lower.includes('cardo')
  ) {
    if (!lower.includes('sans-serif') && !lower.includes('sans')) {
      return 'serif';
    }
  }
  return 'sans';
}

function isObfuscatedInternalId(name: string): boolean {
  const clean = name.replace(/^[A-Z]{6}\+/, '').trim();
  return (
    !clean ||
    /^g_d\d+_f\d+$/i.test(clean) ||
    /^cidfont[+-]?f?\d*$/i.test(clean) ||
    /^(f|t|tt|c|r|font)\d+(_\d+)?$/i.test(clean)
  );
}

/**
 * Strips PDF 6-letter subset prefixes (e.g. 'ABCDEF+Garamond-BoldItalic'),
 * encoding tags (-Identity-H), and stacked style suffixes to recover the
 * real human-readable font family name from inside the PDF file.
 */
export function parsePdfFontName(
  rawFontName: string,
  styleFontFamily?: string,
  descriptor?: PdfFontDescriptorInfo,
  preferredFamilyName?: string
): ParsedPdfFont {
  const rawClean = (rawFontName || '').trim();
  const withoutSubset = rawClean.replace(/^[A-Z]{6}\+/, '').replace(/-\d{4,6}$/, '');
  const combinedForFlags = `${withoutSubset} ${preferredFamilyName || ''} ${
    styleFontFamily || ''
  }`.toLowerCase();

  const bold =
    /bold|black|heavy|demi|semibold|extrabold|ultrabold|xbold/.test(combinedForFlags) ||
    /[-_,](bd|b|bk|hv|sb|db|eb)\b/.test(combinedForFlags) ||
    (descriptor?.fontWeight !== undefined && descriptor.fontWeight >= 600) ||
    (descriptor?.stemV !== undefined && descriptor.stemV >= 110);

  const italic =
    /italic|oblique|slant/.test(combinedForFlags) ||
    /[-_,](it|i|ob|sl)\b/.test(combinedForFlags) ||
    Boolean(descriptor?.isItalic);

  // Start from OpenType 'name' table / /FontDescriptor /FontFamily when present and authentic
  let sourceName =
    preferredFamilyName && !isObfuscatedInternalId(preferredFamilyName)
      ? preferredFamilyName.trim()
      : withoutSubset;

  // Strip CMap / encoding suffixes first (e.g., '-Identity-H', '-WinAnsiEncoding')
  sourceName = sourceName.replace(/[-_](Identity[-_]?[HV]|WinAnsi(Encoding)?|MacRoman(Encoding)?|UCS2|UTF16)$/gi, '');

  // Iteratively strip style/weight/foundry suffixes while preserving full family names when aliased
  const preCompact = sourceName.toLowerCase().replace(/[^a-z0-9]/g, '');
  let base = sourceName;
  if (!POSTSCRIPT_ALIASES[preCompact]) {
    const suffixPattern =
      /[-_, ]?(BoldItalic|BoldOblique|SemiBoldItalic|DemiBoldItalic|ExtraBoldItalic|MediumItalic|LightItalic|BlackItalic|HeavyItalic|BookItalic|SemiBold|DemiBold|ExtraBold|UltraBold|ExtraLight|UltraLight|Bold|Italic|Oblique|Regular|Roman|Medium|Light|Thin|Black|Heavy|Book|Condensed|Narrow|Extended|Semi|Demi|BdIt|Bd|It|Md|Lt|Rg|PSMT|MT|PS|LTPro|LTStd|Std|BT|EF|Com)$/i;

    for (let pass = 0; pass < 4; pass++) {
      const candidateCompact = base.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (POSTSCRIPT_ALIASES[candidateCompact] || DIRECT_GOOGLE_FONTS[base.toLowerCase().trim()]) {
        break;
      }
      const next = base.replace(suffixPattern, '').trim();
      if (!next || next === base || next.length < 2) break;
      base = next;
    }
  }

  base = base.replace(/[-_]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

  // Only fall back to generic family when no authentic font name existed anywhere in the PDF
  if (isObfuscatedInternalId(base)) {
    const sf = (styleFontFamily || '').replace(/['"]/g, '').trim();
    if (sf && sf !== 'sans-serif' && sf !== 'serif' && sf !== 'monospace') {
      base = sf;
    } else if (descriptor?.isMonospace || sf === 'monospace') {
      base = 'Courier';
    } else if (descriptor?.isSerif || sf === 'serif') {
      base = 'Times Roman';
    } else {
      base = 'Helvetica';
    }
  }

  const compactKey = base.toLowerCase().replace(/[^a-z0-9]/g, '');
  let canonicalFamily = POSTSCRIPT_ALIASES[compactKey];
  if (!canonicalFamily) {
    // Also check with spaces collapsed before trailing digits (e.g. 'CMR10' -> 'Computer Modern')
    const noDigitsKey = compactKey.replace(/\d+$/, '');
    if (noDigitsKey.length >= 3 && POSTSCRIPT_ALIASES[noDigitsKey]) {
      canonicalFamily = POSTSCRIPT_ALIASES[noDigitsKey];
    }
  }
  if (!canonicalFamily) {
    canonicalFamily = base
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  const lowerCanonical = canonicalFamily.toLowerCase();
  const standardMatch = PDF_STANDARD_FAMILIES[lowerCanonical];
  const fallbackCategory = standardMatch
    ? standardMatch.category
    : inferCategoryFromName(`${canonicalFamily} ${styleFontFamily || ''}`, descriptor);

  return {
    rawName: rawClean || canonicalFamily,
    canonicalFamily: standardMatch ? standardMatch.canonical : canonicalFamily,
    fallbackCategory,
    bold,
    italic,
    isPdfStandard: Boolean(standardMatch),
  };
}

/**
 * Recommends 2-3 visually similar open-source Google Fonts for ANY font family
 * (both curated desktop/commercial fonts AND completely unknown custom brand fonts
 * classified via name traits + PDF /FontDescriptor flags).
 */
export function getSimilarFontRecommendations(
  canonicalFamily: string,
  fallbackCategory: PdfFontFamily,
  descriptor?: PdfFontDescriptorInfo
): SimilarFontSuggestion[] {
  const lower = canonicalFamily.toLowerCase().trim();

  // 1. Direct curated database match
  if (SIMILAR_FONT_DB[lower]) {
    return SIMILAR_FONT_DB[lower];
  }

  // 2. Partial match against curated database (e.g. "Myriad Pro Condensed" -> "myriad pro")
  for (const [key, suggestions] of Object.entries(SIMILAR_FONT_DB)) {
    if (key.length >= 4 && (lower.includes(key) || key.includes(lower))) {
      return suggestions;
    }
  }

  // 3. Intelligent typographic style classification using BOTH font name cues & PDF /FontDescriptor
  if (descriptor?.isScript || /script|hand|brush|callig|cursive|signature|pen/.test(lower)) {
    return [
      { family: 'Caveat', reason: 'Natural handwritten script match' },
      { family: 'Dancing Script', reason: 'Flowing calligraphic script' },
    ];
  }

  if (fallbackCategory === 'mono' || descriptor?.isMonospace) {
    return [
      { family: 'IBM Plex Mono', reason: 'Crisp technical monospace match' },
      { family: 'JetBrains Mono', reason: 'High-clarity modern monospace' },
      { family: 'Cousine', reason: 'Classic Courier-proportioned monospace' },
    ];
  }

  if (fallbackCategory === 'serif' || descriptor?.isSerif) {
    if (/slab|egypt|clarendon|rockwell|museo|arvo|bitter/.test(lower)) {
      return [
        { family: 'Bitter', reason: 'Balanced slab-serif proportions' },
        { family: 'Roboto Slab', reason: 'Modern geometric slab-serif' },
        { family: 'Arvo', reason: 'Sturdy display & text slab-serif' },
      ];
    }
    if (/didot|bodoni|modern|vogue|display|fashion|luxe|headline/.test(lower)) {
      return [
        { family: 'Playfair Display', reason: 'High-contrast editorial display serif' },
        { family: 'Bodoni Moda', reason: 'Refined modern Didone serif' },
        { family: 'DM Serif Display', reason: 'Crisp headline serif' },
      ];
    }
    if (/garamond|old|classic|book|antiqua|palatino|caslon|sabon|jenson/.test(lower)) {
      return [
        { family: 'EB Garamond', reason: 'Classical old-style book serif' },
        { family: 'Crimson Pro', reason: 'Refined editorial print serif' },
        { family: 'Newsreader', reason: 'Readable publication serif' },
      ];
    }
    return [
      { family: 'Source Serif 4', reason: 'Versatile document & publication serif' },
      { family: 'Lora', reason: 'Balanced contemporary serif' },
      { family: 'Tinos', reason: 'Standard Times-metric serif' },
    ];
  }

  // Sans-serif sub-classification
  if (/cond|narrow|comp|tall|tight/.test(lower)) {
    return [
      { family: 'Barlow Condensed', reason: 'Compact condensed sans-serif' },
      { family: 'Roboto Condensed', reason: 'Clean narrow document sans' },
      { family: 'Archivo Narrow', reason: 'Crisp condensed grotesque' },
    ];
  }
  if (/round|soft|bubbl|friend|nunito|quicksand|varela/.test(lower)) {
    return [
      { family: 'Nunito', reason: 'Warm rounded geometric sans' },
      { family: 'Quicksand', reason: 'Soft rounded sans-serif' },
      { family: 'Plus Jakarta Sans', reason: 'Friendly modern sans' },
    ];
  }
  if (/geo|futura|avant|century|circular|gotham|gilroy|outfit|poppins|mont/.test(lower)) {
    return [
      { family: 'Plus Jakarta Sans', reason: 'Modern geometric sans proportions' },
      { family: 'Montserrat', reason: 'Classic geometric display & body sans' },
      { family: 'Outfit', reason: 'Clean circular geometric sans' },
    ];
  }
  if (/grotesk|grotesque|gothic|swiss|neue|haas|inter|graphik|aktiv|univers|akzidenz/.test(lower)) {
    return [
      { family: 'Inter', reason: 'Clean Swiss neo-grotesque proportions' },
      { family: 'IBM Plex Sans', reason: 'Structured modern grotesque' },
      { family: 'Archivo', reason: 'Balanced editorial grotesque' },
    ];
  }
  if (/tech|cyber|space|euro|micro|exo|futur|digital|mono/.test(lower)) {
    return [
      { family: 'Space Grotesk', reason: 'Technical geometric sans' },
      { family: 'Exo 2', reason: 'Modern engineered sans-serif' },
      { family: 'IBM Plex Sans', reason: 'Crisp technical document sans' },
    ];
  }

  // Universal crisp humanist/modern sans recommendations
  return [
    { family: 'Inter', reason: 'Clean neutral sans-serif match' },
    { family: 'Source Sans 3', reason: 'Readable humanist document sans' },
    { family: 'DM Sans', reason: 'Modern geometric-neutral sans' },
  ];
}

/**
 * Dynamically injects a Google Fonts stylesheet link once per family.
 */
export function ensureGoogleFontLoaded(googleFamily: string): void {
  if (typeof document === 'undefined' || loadedGoogleFonts.has(googleFamily)) return;
  loadedGoogleFonts.add(googleFamily);
  const encoded = encodeURIComponent(googleFamily).replace(/%20/g, '+');
  const href = `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,400;0,600;0,700;1,400;1,700&display=swap`;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.dataset.folioFont = googleFamily;
  document.head.appendChild(link);
}

/**
 * Measures canvas glyph width differentials against three baseline fonts to
 * detect whether a desktop/system font is installed locally on the user's OS.
 */
export function isSystemFontInstalled(familyName: string): boolean {
  if (typeof document === 'undefined') return false;
  const key = familyName.toLowerCase().trim();
  if (systemFontCheckCache.has(key)) {
    return systemFontCheckCache.get(key)!;
  }

  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const testString = 'mmmmmmmmmmlliWW1234567890@#%&';
    const baselines = ['monospace', 'sans-serif', 'serif'];

    const installed = baselines.some((base) => {
      ctx.font = `48px ${base}`;
      const baseWidth = ctx.measureText(testString).width;
      ctx.font = `48px "${familyName.replace(/"/g, '')}", ${base}`;
      const testedWidth = ctx.measureText(testString).width;
      return Math.abs(testedWidth - baseWidth) > 0.5;
    });

    systemFontCheckCache.set(key, installed);
    return installed;
  } catch {
    return false;
  }
}

/**
 * Removes any previously registered browser FontFace instances for a family so
 * updated hybrid fonts (e.g., after adjusting stroke thickness) render immediately.
 */
export function unregisterCustomFontFamilyFromBrowser(
  familyName: string,
  assetIdsToClear: string[] = []
): void {
  for (const id of assetIdsToClear) {
    registeredCustomFontIds.delete(id);
  }
  if (typeof document === 'undefined' || !document.fonts) return;
  const targetLower = familyName.replace(/^["']|["']$/g, '').toLowerCase();
  const toRemove: FontFace[] = [];
  document.fonts.forEach((face) => {
    const faceFam = face.family.replace(/^["']|["']$/g, '').toLowerCase();
    if (faceFam === targetLower) {
      toRemove.push(face);
    }
  });
  for (const face of toRemove) {
    try {
      document.fonts.delete(face);
    } catch {
      // Ignore FontFaceSet deletion errors
    }
  }
}

/**
 * Registers an uploaded TTF/OTF font asset into the browser's FontFaceSet with
 * explicit weight and style descriptors so Regular, Bold, Italic, and Bold Italic
 * variants render accurately during live inline text editing.
 */
export async function registerCustomFontInBrowser(asset: CustomFontAsset): Promise<void> {
  if (typeof FontFace === 'undefined' || registeredCustomFontIds.has(asset.id)) return;
  try {
    const copy = new Uint8Array(asset.bytes.byteLength);
    copy.set(asset.bytes);
    const descriptors: FontFaceDescriptors = {
      weight: asset.fontWeight ? String(asset.fontWeight) : '400',
      style: asset.fontStyle || 'normal',
    };
    const face = new FontFace(asset.familyName, copy.buffer, descriptors);
    await face.load();
    document.fonts.add(face);
    registeredCustomFontIds.add(asset.id);
  } catch {
    // Gracefully skip invalid font files without crashing the studio
  }
}

export interface FontResolutionResult {
  status: FontResolutionStatus;
  activeCssFamily: string;
  matchedFontLabel: string;
  installAdvice: string;
  recommendedSimilar: SimilarFontSuggestion[];
  customFontId?: string;
  googleFontFamily?: string;
}

export function resolveFontForFamily(
  canonicalFamily: string,
  fallbackCategory: PdfFontFamily,
  customFonts: CustomFontAsset[],
  descriptor?: PdfFontDescriptorInfo
): FontResolutionResult {
  const lower = canonicalFamily.toLowerCase().trim();
  const categoryFallbackCss = fontFamilyToCss(fallbackCategory);

  // Tier 1: User-uploaded custom TTF/OTF bound to this family or matching name
  const matchedCustom = customFonts.find(
    (cf) =>
      cf.familyName.toLowerCase() === lower ||
      cf.boundPdfFamilies.some((bf) => bf.toLowerCase() === lower)
  );
  if (matchedCustom) {
    return {
      status: 'custom',
      activeCssFamily: `"${matchedCustom.familyName}", ${categoryFallbackCss}`,
      matchedFontLabel: `${matchedCustom.familyName} (Embedded TTF/OTF)`,
      installAdvice: `Using uploaded "${matchedCustom.fileName}". Exported PDFs will embed this exact typeface.`,
      recommendedSimilar: [],
      customFontId: matchedCustom.id,
    };
  }

  // Tier 2: Built-in PDF Standard 14 Fonts (Helvetica, Times Roman, Courier)
  if (PDF_STANDARD_FAMILIES[lower]) {
    const std = PDF_STANDARD_FAMILIES[lower];
    return {
      status: 'standard',
      activeCssFamily: fontFamilyToCss(std.category),
      matchedFontLabel: `${std.canonical} (PDF Standard)`,
      installAdvice: `Native PDF standard font — retained automatically during editing and export.`,
      recommendedSimilar: [],
    };
  }

  // Tier 3: Exact Direct Google Font match
  const directGoogle = DIRECT_GOOGLE_FONTS[lower];
  if (directGoogle) {
    ensureGoogleFontLoaded(directGoogle);
    return {
      status: 'web',
      activeCssFamily: `"${directGoogle}", ${categoryFallbackCss}`,
      matchedFontLabel: `${directGoogle} (Exact Web Font)`,
      installAdvice: `Exact font loaded via Google Fonts for live editing. Upload ${directGoogle}.ttf to also embed exact glyphs in exported PDFs.`,
      recommendedSimilar: [],
      googleFontFamily: directGoogle,
    };
  }

  const similar = getSimilarFontRecommendations(canonicalFamily, fallbackCategory, descriptor);

  // Tier 4a: Locally Installed System Font on User's OS
  if (isSystemFontInstalled(canonicalFamily)) {
    return {
      status: 'system',
      activeCssFamily: `"${canonicalFamily}", ${categoryFallbackCss}`,
      matchedFontLabel: `${canonicalFamily} (Installed Locally)`,
      installAdvice: `Found locally on your device for live editing. Upload its .ttf/.otf file to embed exact glyphs in exported PDFs.`,
      recommendedSimilar: similar,
    };
  }

  // Tier 4b: Missing Font — Auto-load closest similar Google Font + Advise Similar Fonts & Install Steps
  const primarySimilar = similar[0];
  if (primarySimilar) {
    ensureGoogleFontLoaded(primarySimilar.family);
    const altNames = similar.map((s) => s.family).join(', ');
    return {
      status: 'missing',
      activeCssFamily: `"${primarySimilar.family}", ${categoryFallbackCss}`,
      matchedFontLabel: `Not installed · Previewing ${primarySimilar.family}`,
      installAdvice: `"${canonicalFamily}" isn't installed on your device. Closest similar fonts: ${altNames} (${primarySimilar.reason}). Upload ${canonicalFamily}.ttf/.otf to keep the exact original.`,
      recommendedSimilar: similar,
      googleFontFamily: primarySimilar.family,
    };
  }

  return {
    status: 'missing',
    activeCssFamily: categoryFallbackCss,
    matchedFontLabel: `Not installed (${fallbackCategory})`,
    installAdvice: `Install "${canonicalFamily}" on your device or upload its .ttf/.otf file to retain the exact typeface.`,
    recommendedSimilar: [],
  };
}

/**
 * Scans every page of the active StudioDocument and returns a complete Font Audit
 * with true detected font names, embedded status, similar-font recommendations, and install advice.
 */
export function buildDocumentFontAudit(
  doc: StudioDocument,
  customFonts: CustomFontAsset[]
): FontAuditEntry[] {
  const map = new Map<
    string,
    {
      canonicalFamily: string;
      rawPdfFonts: Set<string>;
      fallbackCategory: PdfFontFamily;
      blockCount: number;
      descriptor?: PdfFontDescriptorInfo;
      isEmbeddedInPdf?: boolean;
    }
  >();

  for (const page of doc.pages) {
    for (const block of page.textBlocks) {
      const canonical =
        block.style.customFontFamily ||
        block.detectedFontFamily ||
        (block.style.fontFamily === 'serif'
          ? 'Times Roman'
          : block.style.fontFamily === 'mono'
          ? 'Courier'
          : 'Helvetica');
      const key = canonical.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.blockCount += 1;
        if (block.detectedPdfFont) existing.rawPdfFonts.add(block.detectedPdfFont);
        if (!existing.descriptor && block.detectedFontDescriptor) {
          existing.descriptor = block.detectedFontDescriptor;
        }
        if (block.detectedFontDescriptor?.isEmbedded) {
          existing.isEmbeddedInPdf = true;
        }
      } else {
        map.set(key, {
          canonicalFamily: canonical,
          rawPdfFonts: new Set(block.detectedPdfFont ? [block.detectedPdfFont] : []),
          fallbackCategory: block.style.fontFamily,
          blockCount: 1,
          descriptor: block.detectedFontDescriptor,
          isEmbeddedInPdf: block.detectedFontDescriptor?.isEmbedded,
        });
      }
    }
  }

  const entries: FontAuditEntry[] = [];
  for (const item of map.values()) {
    const res = resolveFontForFamily(
      item.canonicalFamily,
      item.fallbackCategory,
      customFonts,
      item.descriptor
    );
    entries.push({
      canonicalFamily: item.canonicalFamily,
      rawPdfFonts: Array.from(item.rawPdfFonts),
      fallbackCategory: item.fallbackCategory,
      blockCount: item.blockCount,
      isEmbeddedInPdf: item.isEmbeddedInPdf,
      ...res,
    });
  }

  // Sort missing fonts to the top for visibility, then by usage count
  const rank: Record<FontResolutionStatus, number> = {
    missing: 0,
    custom: 1,
    web: 2,
    system: 3,
    standard: 4,
  };
  return entries.sort((a, b) => rank[a.status] - rank[b.status] || b.blockCount - a.blockCount);
}

/**
 * Resolves the exact CSS font-family stack for rendering a specific TextBlock
 * on the interactive PDF page canvas and inline textarea editor.
 */
export function resolveBlockCssFont(
  block: TextBlock,
  customFonts: CustomFontAsset[]
): string {
  // 1. Explicit custom uploaded font ID selected by user
  if (block.style.customFontId) {
    const cf = customFonts.find((f) => f.id === block.style.customFontId);
    if (cf) {
      return `"${cf.familyName}", ${fontFamilyToCss(block.style.fontFamily)}`;
    }
  }

  // 2. Explicit family override or detected PDF font family
  const targetFamily = block.style.customFontFamily || block.detectedFontFamily;
  if (targetFamily) {
    const res = resolveFontForFamily(
      targetFamily,
      block.style.fontFamily,
      customFonts,
      block.detectedFontDescriptor
    );
    return res.activeCssFamily;
  }

  return fontFamilyToCss(block.style.fontFamily);
}

/**
 * Finds the custom font asset (if any) matching the block's font family AND bold/italic style
 * that should be embedded via fontkit when exporting a given TextBlock into a vector PDF.
 */
export function findCustomFontForBlock(
  block: TextBlock,
  customFonts: CustomFontAsset[]
): CustomFontAsset | null {
  const wantBold = Boolean(block.style.bold);
  const wantItalic = Boolean(block.style.italic);

  const pickBestVariant = (candidates: CustomFontAsset[]): CustomFontAsset | null => {
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0];
    let best = candidates[0];
    let bestScore = -1;
    for (const cf of candidates) {
      const isBold = (cf.fontWeight ?? 400) >= 600;
      const isItalic = cf.fontStyle === 'italic';
      let score = 0;
      if (isBold === wantBold) score += 4;
      if (isItalic === wantItalic) score += 2;
      if (cf.id === block.style.customFontId) score += 1;
      if (score > bestScore) {
        bestScore = score;
        best = cf;
      }
    }
    return best;
  };

  if (block.style.customFontId) {
    const explicit = customFonts.find((f) => f.id === block.style.customFontId);
    if (explicit) {
      const famLower = explicit.familyName.toLowerCase();
      const sameFamily = customFonts.filter((f) => f.familyName.toLowerCase() === famLower);
      return pickBestVariant(sameFamily) || explicit;
    }
  }

  const family = (block.style.customFontFamily || block.detectedFontFamily || '').toLowerCase();
  if (!family) return null;
  const matching = customFonts.filter(
    (cf) =>
      cf.familyName.toLowerCase() === family ||
      cf.boundPdfFamilies.some((bf) => bf.toLowerCase() === family)
  );
  return pickBestVariant(matching);
}
