/** Shaped like the spread: a cover block and lines on the left page, lines on the right. */
export function SpreadSkeleton({
  variant,
  titleId,
}: {
  variant: "page" | "dialog";
  titleId?: string;
}) {
  return (
    <div
      aria-busy="true"
      className="book-spread book-skeleton"
      data-variant={variant}
    >
      <span id={titleId} className="sr-only">
        Opening the book
      </span>
      <div className="book-page-left">
        <div className="book-top">
          <div className="book-cover-stage">
            <div className="book-cover sk" style={{ transform: "none" }} />
          </div>
          <div className="book-details">
            <div className="sk h-10 w-[90%]" />
            <div className="sk mt-3 h-4 w-[70%]" />
            <div className="sk mt-5 h-3.5 w-[45%]" />
            <div className="sk mt-2 h-3.5 w-[60%]" />
            <div className="sk mt-5 h-6 w-[50%]" />
          </div>
        </div>
      </div>
      <div className="book-page-right">
        <div className="sk h-6 w-[30%]" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="sk mt-4 h-4 w-full" />
        ))}
        <div className="sk mt-8 h-6 w-[40%]" />
        {[80, 62, 45].map((w) => (
          <div
            key={w}
            className="sk mt-3 h-3 rounded-[2px]"
            style={{ width: `${w}%` }}
          />
        ))}
      </div>
    </div>
  );
}
