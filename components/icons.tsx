const P = (d: string, size = 16) => function Icon(props: { size?: number }) {
  const s = props.size ?? size;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d.split("|").map((x, i) => <path key={i} d={x} />)}
    </svg>
  );
};
export const IPlus = P("M12 5v14|M5 12h14");
export const ISend = P("M5 12h14|M13 6l6 6-6 6");
export const IPlay = P("M7 5v14l11-7z");
export const IPause = P("M8 5v14|M16 5v14");
export const IUndo = P("M9 14L4 9l5-5|M4 9h10a6 6 0 0 1 0 12h-3");
export const IRedo = P("M15 14l5-5-5-5|M20 9H10a6 6 0 0 0 0 12h3");
export const IX = P("M6 6l12 12|M18 6L6 18");
export const IMenu = P("M4 7h16|M4 12h16|M4 17h16");
export const IScissors = P("M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M20 4L8.1 15.9|M14.5 14.5L20 20|M8.1 8.1L12 12");
export const ITrash = P("M4 7h16|M10 11v6|M14 11v6|M6 7l1 13h10l1-13|M9 7V4h6v3");
export const IText = P("M5 6V4h14v2|M12 4v16|M9 20h6");
export const IMusic = P("M9 18V5l11-2v13|M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z|M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z");
export const IStar = P("M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z");
export const IFolder = P("M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z");
export const IFile = P("M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z|M14 3v6h6");
export const IDownload = P("M12 4v12|M7 11l5 5 5-5|M5 20h14");
export const IRefresh = P("M20 12a8 8 0 1 1-2.3-5.7|M20 4v5h-5");
export const IZoomIn = P("M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z|M21 21l-4.3-4.3|M11 8v6|M8 11h6");
export const IZoomOut = P("M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z|M21 21l-4.3-4.3|M8 11h6");
export const IChevronL = P("M15 18l-6-6 6-6");
export const ISpark = P("M12 3v4|M12 17v4|M3 12h4|M17 12h4|M6 6l2.5 2.5|M15.5 15.5L18 18|M6 18l2.5-2.5|M15.5 8.5L18 6");
export const IVolume = P("M4 9v6h4l5 4V5L8 9z|M16 9a4 4 0 0 1 0 6");
export const ICrop = P("M6 2v14a2 2 0 0 0 2 2h14|M18 22V8a2 2 0 0 0-2-2H2");
