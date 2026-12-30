/**
 * Composants que ni Cargo ni npm ne décrivent : bibliothèques embarquées par DuckDB (son archive n'en
 * garde pas les fichiers de licence : licence et copyright relevés dans l'en-tête de leurs sources),
 * bibliothèques Android, logos. Lus par `notices.ts`.
 */

export interface Declared {
  name: string;
  license: string;
  /** Mention à placer dans le texte type de la licence (`scripts/notices/<licence>.txt`). */
  copyright: string;
  url: string;
}

/**
 * Dossiers de `third_party` dans l'archive de DuckDB. Un dossier absent d'ici fait échouer la collecte :
 * relever sa licence dans ses sources, puis l'ajouter.
 */
export const DUCKDB_THIRD_PARTY: Record<string, Declared> = {
  brotli: {
    name: 'Brotli',
    license: 'MIT',
    copyright: 'Copyright (c) 2009, 2010, 2013-2018 by the Brotli Authors.',
    url: 'https://github.com/google/brotli',
  },
  concurrentqueue: {
    name: 'concurrentqueue',
    license: 'BSD-2-Clause',
    copyright: 'Copyright (c) 2013-2016, Cameron Desrochers.',
    url: 'https://github.com/cameron314/concurrentqueue',
  },
  fast_float: {
    name: 'fast_float',
    license: 'MIT',
    copyright: 'Copyright (c) 2021 The fast_float authors',
    url: 'https://github.com/fastfloat/fast_float',
  },
  fastpforlib: {
    name: 'FastPFor',
    license: 'Apache-2.0',
    copyright: '(c) Daniel Lemire, http://fastpforlib.me/en/',
    url: 'https://github.com/fast-pack/FastPFor',
  },
  fmt: {
    name: '{fmt}',
    license: 'MIT',
    copyright: 'Copyright (c) 2012 - present, Victor Zverovich',
    url: 'https://github.com/fmtlib/fmt',
  },
  fsst: {
    name: 'FSST',
    license: 'MIT',
    copyright: 'Copyright 2018-2020, CWI, TU Munich, FSU Jena',
    url: 'https://github.com/cwida/fsst',
  },
  httplib: {
    name: 'cpp-httplib',
    license: 'MIT',
    copyright: 'Copyright (c) 2026 Yuji Hirose. All rights reserved.',
    url: 'https://github.com/yhirose/cpp-httplib',
  },
  hyperloglog: {
    name: 'HyperLogLog (Redis)',
    license: 'BSD-3-Clause',
    copyright:
      'Copyright (c) 2014, Salvatore Sanfilippo <antirez at gmail dot com>\nCopyright (c) 2006-2015, Salvatore Sanfilippo <antirez at gmail dot com>\nCopyright (c) 2015, Oran Agra\nCopyright (c) 2015, Redis Labs, Inc\nAll rights reserved.',
    url: 'https://github.com/redis/redis',
  },
  jaro_winkler: {
    name: 'jaro_winkler',
    license: 'MIT',
    copyright: 'Copyright © 2022 Max Bachmann',
    url: 'https://github.com/rapidfuzz/jarowinkler-cpp',
  },
  lz4: {
    name: 'LZ4',
    license: 'BSD-2-Clause',
    copyright: 'Copyright (C) 2011-2020, Yann Collet.',
    url: 'https://github.com/lz4/lz4',
  },
  mbedtls: {
    name: 'Mbed TLS',
    license: 'Apache-2.0',
    copyright: 'Copyright The Mbed TLS Contributors',
    url: 'https://github.com/Mbed-TLS/mbedtls',
  },
  miniz: {
    name: 'miniz',
    license: 'MIT',
    copyright:
      'Copyright 2013-2014 RAD Game Tools and Valve Software\nCopyright 2010-2014 Rich Geldreich and Tenacious Software LLC',
    url: 'https://github.com/richgel999/miniz',
  },
  parquet: {
    name: 'Apache Parquet (format)',
    license: 'Apache-2.0',
    copyright: 'Copyright The Apache Software Foundation',
    url: 'https://github.com/apache/parquet-format',
  },
  pcg: {
    name: 'PCG Random',
    license: 'Apache-2.0',
    copyright: "Copyright 2014-2019 Melissa O'Neill <oneill@pcg-random.org>",
    url: 'https://github.com/imneme/pcg-cpp',
  },
  pdqsort: {
    name: 'pdqsort',
    license: 'Zlib',
    copyright: 'Copyright (c) 2021 Orson Peters',
    url: 'https://github.com/orlp/pdqsort',
  },
  re2: {
    name: 'RE2',
    license: 'BSD-3-Clause',
    copyright: 'Copyright (c) 2009 The RE2 Authors. All rights reserved.',
    url: 'https://github.com/google/re2',
  },
  ska_sort: {
    name: 'ska_sort',
    license: 'BSL-1.0',
    copyright: 'Copyright Malte Skarupke 2016.',
    url: 'https://github.com/skarupke/ska_sort',
  },
  skiplist: {
    name: 'SkipList',
    license: 'MIT',
    copyright: 'Copyright (c) 2015-2023 Paul Ross. All rights reserved.',
    url: 'https://github.com/paulross/skiplist',
  },
  snappy: {
    name: 'Snappy',
    license: 'BSD-3-Clause',
    copyright: 'Copyright 2011, Google Inc. All rights reserved.',
    url: 'https://github.com/google/snappy',
  },
  tdigest: {
    name: 't-digest',
    license: 'Apache-2.0',
    copyright: 'Licensed to Derrick R. Burns under one or more contributor license agreements.',
    url: 'https://github.com/derrickburns/tdigest',
  },
  thrift: {
    name: 'Apache Thrift',
    license: 'Apache-2.0',
    copyright:
      'Apache Thrift\nCopyright (C) 2006 - 2019, The Apache Software Foundation\n\nThis product includes software developed at The Apache Software Foundation (http://www.apache.org/).',
    url: 'https://github.com/apache/thrift',
  },
  utf8proc: {
    name: 'utf8proc',
    license: 'MIT',
    copyright:
      'Copyright (c) 2014-2021 Steven G. Johnson, Jiahao Chen, Peter Colberg, Tony Kelman, Scott P. Jones, and other contributors.\nCopyright (c) 2009 Public Software Group e. V., Berlin, Germany',
    url: 'https://github.com/JuliaStrings/utf8proc',
  },
  vergesort: {
    name: 'vergesort',
    license: 'MIT',
    copyright: 'Copyright (c) 2015-2020 Morwenn\nCopyright (c) 2015 Orson Peters',
    url: 'https://github.com/Morwenn/vergesort',
  },
  yyjson: {
    name: 'yyjson',
    license: 'MIT',
    copyright: 'Copyright (c) 2020 YaoYuan <ibireme@gmail.com>',
    url: 'https://github.com/ibireme/yyjson',
  },
  zstd: {
    name: 'Zstandard',
    license: 'BSD-3-Clause',
    copyright:
      'Copyright (c) Meta Platforms, Inc. and affiliates. All rights reserved.\nCopyright (c) 2016 Tino Reichardt (threading)',
    url: 'https://github.com/facebook/zstd',
  },
};

/** Code repris dans les sources de DuckDB (`src/`) ou de ses bibliothèques, sous une autre licence. */
export const DUCKDB_SOURCES: Declared[] = [
  {
    name: 'libdivsufsort (Zstandard)',
    license: 'MIT',
    copyright: 'Copyright (c) 2003-2008 Yuta Mori All Rights Reserved.',
    url: 'https://github.com/y-256/libdivsufsort',
  },
  {
    name: 'LightweightSemaphore (concurrentqueue)',
    license: 'Zlib',
    copyright: 'Copyright (c) 2015 Jeff Preshing',
    url: 'https://github.com/preshing/cpp11-on-multicore',
  },
  {
    name: 'robin-hood-hashing',
    license: 'MIT',
    copyright: 'Copyright (c) 2018-2021 Martin Ankerl',
    url: 'https://github.com/martinus/robin-hood-hashing',
  },
  {
    name: 'Merge sort tree (Hyper)',
    license: 'MIT',
    copyright: 'Copyright 2022 salesforce.com, inc.',
    url: 'https://github.com/duckdb/duckdb',
  },
  {
    name: 'Apache Arrow (ADBC, nanoarrow)',
    license: 'Apache-2.0',
    copyright:
      'Apache Arrow\nCopyright The Apache Software Foundation\n\nThis product includes software developed at The Apache Software Foundation (http://www.apache.org/).',
    url: 'https://github.com/apache/arrow-nanoarrow',
  },
];

/** Licence des bibliothèques Android, par groupe Maven (POM relevés sur les dépôts de Google et Maven). */
export const ANDROID_GROUPS: { prefix: string; license: string; copyright: string }[] = [
  {
    prefix: 'androidx.',
    license: 'Apache-2.0',
    copyright: 'Copyright The Android Open Source Project',
  },
  {
    prefix: 'com.google.android.material',
    license: 'Apache-2.0',
    copyright: 'Copyright The Android Open Source Project',
  },
  {
    prefix: 'com.fasterxml.jackson.',
    license: 'Apache-2.0',
    copyright: 'Copyright (c) 2007- Tatu Saloranta, tatu.saloranta@iki.fi (Jackson JSON processor)',
  },
];

/** Bibliothèques que les précédentes entraînent, absentes de nos fichiers Gradle. */
export const ANDROID_TRANSITIVE: (Declared & { via: string })[] = [
  {
    name: 'AndroidX (activity, annotation, collection, core, fragment, lifecycle, recyclerview…)',
    copyright: 'Copyright The Android Open Source Project',
    url: 'https://developer.android.com/jetpack/androidx',
    via: 'AndroidX, Material Components',
  },
  {
    name: 'jackson-core, jackson-annotations',
    copyright: 'Copyright (c) 2007- Tatu Saloranta, tatu.saloranta@iki.fi (Jackson JSON processor)',
    url: 'https://github.com/FasterXML/jackson',
    via: 'jackson-databind',
  },
  {
    name: 'kotlin-stdlib',
    copyright: 'Copyright 2010-2026 JetBrains s.r.o. and Kotlin Programming Language contributors.',
    url: 'https://github.com/JetBrains/kotlin',
    via: 'Kotlin',
  },
  {
    name: 'kotlinx-coroutines',
    copyright: 'Copyright 2016-2026 JetBrains s.r.o. and contributors.',
    url: 'https://github.com/Kotlin/kotlinx.coroutines',
    via: 'AndroidX',
  },
  {
    name: 'error_prone_annotations',
    copyright: 'Copyright The Error Prone Authors.',
    url: 'https://github.com/google/error-prone',
    via: 'Material Components',
  },
  {
    name: 'listenablefuture (Guava)',
    copyright: 'Copyright The Guava Authors',
    url: 'https://github.com/google/guava',
    via: 'AndroidX',
  },
  {
    name: 'jspecify',
    copyright: 'Copyright The JSpecify Authors',
    url: 'https://github.com/jspecify/jspecify',
    via: 'AndroidX',
  },
].map((c) => ({ ...c, license: 'Apache-2.0' }));

/** Outil de compilation, mais son chargeur de modules part dans l'interface. */
export const VITE: Declared = {
  name: 'Vite (module loader)',
  license: 'MIT',
  copyright: 'Copyright (c) 2019-present, VoidZero Inc. and Vite contributors',
  url: 'https://github.com/vitejs/vite',
};

/** Logos (`src/assets/providers/README.md`, `src/assets/ai/README.md`). */
export const IMAGES: (Declared & { version: string })[] = [
  {
    name: 'Devicon',
    version: '2.17.0',
    license: 'MIT',
    copyright: 'Copyright (c) 2015 konpa',
    url: 'https://github.com/devicons/devicon',
  },
  {
    name: 'Octicons (GitHub Copilot)',
    version: '',
    license: 'MIT',
    copyright: 'Copyright (c) GitHub Inc.',
    url: 'https://github.com/primer/octicons',
  },
  {
    name: 'Simple Icons (Claude)',
    version: '',
    license: 'CC0-1.0',
    copyright: '',
    url: 'https://github.com/simple-icons/simple-icons',
  },
  {
    name: 'SVG Logos (Gemini, OpenAI)',
    version: '',
    license: 'CC0-1.0',
    copyright: '',
    url: 'https://github.com/gilbarbara/logos',
  },
];

/** Mention de copyright des composants qui n'en livrent aucune (ni fichier de licence, ni auteurs). */
export const COPYRIGHTS: Record<string, string> = {
  'qrcode-generator': 'Copyright (c) 2009 Kazuhiko Arase',
  'webview2-com': 'Copyright (c) Bill Avery',
  'webview2-com-macros': 'Copyright (c) Bill Avery',
  'webview2-com-sys': 'Copyright (c) Bill Avery',
};

/**
 * Crates compilées dans la bibliothèque standard de Rust, liée à l'application : la distribution en
 * liste bien plus (outils de sa compilation, autres systèmes).
 */
export const RUST_STD_CRATES = [
  'addr2line',
  'adler2',
  'cfg-if',
  'gimli',
  'hashbrown',
  'libc',
  'memchr',
  'miniz_oxide',
  'object',
  'rustc-demangle',
  'rustc-literal-escaper',
];
