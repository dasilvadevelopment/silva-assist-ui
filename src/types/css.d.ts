/**
 * Type declarations for CSS imports so `tsc --noEmit` understands them.
 * The actual CSS handling is done by the Metro/webpack bundlers at build time.
 */
declare module '*.css';

declare module '*.module.css' {
  const classes: { readonly [key: string]: string };
  export default classes;
}