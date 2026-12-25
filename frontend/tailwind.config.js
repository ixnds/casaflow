/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#0a0a0a",
        surface: "#141414",
        sage: "#acc98f",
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
        sageGlow: "0 0 32px -8px rgba(172, 201, 143, 0.35)",
      },
    },
  },
  plugins: [],
};
