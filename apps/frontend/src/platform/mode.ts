// Build-mode isolation keeps the native bridge and dependencies out of the WEB bundle.
export const nativeBuild = import.meta.env.MODE === "android";
