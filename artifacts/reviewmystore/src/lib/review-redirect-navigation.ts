export function navigateToReviewTarget(targetPath: string) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  window.location.replace(`${base}${targetPath}`);
}