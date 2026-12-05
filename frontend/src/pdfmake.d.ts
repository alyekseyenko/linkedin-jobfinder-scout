declare module 'pdfmake/build/pdfmake' {
  export interface PdfMakeInstance {
    addVirtualFileSystem: (vfs: Record<string, string>) => void;
    createPdf: (docDefinition: unknown) => {
      download: (filename?: string) => void;
      getBuffer: (cb: (buffer: Uint8Array) => void) => void;
    };
  }
  const pdfMake: PdfMakeInstance;
  export default pdfMake;
}

declare module 'pdfmake/build/vfs_fonts' {
  const vfs: Record<string, string>;
  export default vfs;
}
