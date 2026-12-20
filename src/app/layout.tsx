import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Fraunces } from "next/font/google";
import "./globals.css";

const fuente = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
// Serif solo para titulares (h1/h2) -- el cuerpo, botones e inputs se quedan
// en la sans de arriba. El contraste entre las dos es lo que le da caracter
// a la tipografia, no un reemplazo total.
const fuenteTitulares = Fraunces({ subsets: ["latin"], variable: "--font-serif", display: "swap", axes: ["opsz"] });

export const metadata: Metadata = {
  title: "Frondix",
  description: "Genera tu propio ERP en 5 pasos. Convierte tu Excel en una herramienta que no se rompe.",
};

export const viewport: Viewport = { themeColor: "#237a50" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${fuente.variable} ${fuenteTitulares.variable}`}>
      <body>
        {children}
      </body>
    </html>
  );
}
