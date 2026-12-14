import type { Metadata, Viewport } from "next";
import "./globals.css";
import { fontFaceCss } from "@/lib/fonts";
import { keyframesCss } from "@/lib/animations";

export const metadata: Metadata = {
  title: "AI Creative Studio",
  description: "AI와 대화하며 영상을 분석하고 편집하는 크리에이티브 스튜디오",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#FFFFFF" };

// Font faces and caption keyframes are generated from the same shared modules
// the renderer uses (lib/fonts.ts, lib/animations.ts).
const sharedCss = `${fontFaceCss()}\n@property --mark{syntax:"<number>";inherits:true;initial-value:1}\n${keyframesCss()}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko">
      <head>
        <style dangerouslySetInnerHTML={{ __html: sharedCss }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
