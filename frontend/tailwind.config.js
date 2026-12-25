/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#0f0d0b",
        surface: "#161311",
        sage: "#e86a33",
        amberSoft: "#f59e0b",
        coral: "#ef4444",
      },
      fontFamily: {
        sans: [
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
      },
      boxShadow: {
        glass: "0 20px 50px -24px rgba(0, 0, 0, 0.85)",
        sageGlow: "0 0 32px -8px rgba(232, 106, 51, 0.35)",
      },
    },
  },
  plugins: [],
};
