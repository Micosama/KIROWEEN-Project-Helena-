/**
 * pdfjs-dist ships its own types, but not for every file in its legacy folder. These declarations
 * keep the build happy either way. src/lib/pdfjsLoader.ts casts the module to the small interface
 * it actually uses (PdfjsLike in src/lib/pdfText.ts).
 */
declare module 'pdfjs-dist/legacy/build/pdf.mjs';
