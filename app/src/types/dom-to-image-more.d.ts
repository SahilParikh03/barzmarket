declare module 'dom-to-image-more' {
  interface Options {
    width?: number;
    height?: number;
    style?: Partial<CSSStyleDeclaration>;
    filter?: (node: Node) => boolean;
    bgcolor?: string;
    quality?: number;
    imagePlaceholder?: string;
    cacheBust?: boolean;
  }

  function toBlob(node: Node, options?: Options): Promise<Blob>;
  function toPng(node: Node, options?: Options): Promise<string>;
  function toJpeg(node: Node, options?: Options): Promise<string>;
  function toSvg(node: Node, options?: Options): Promise<string>;
  function toPixelData(node: Node, options?: Options): Promise<Uint8ClampedArray>;

  export default { toBlob, toPng, toJpeg, toSvg, toPixelData };
}
