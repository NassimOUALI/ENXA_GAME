// Wrangler bundles .html files as text (its default module rules): party/admin.html
declare module '*.html' {
  const text: string
  export default text
}
