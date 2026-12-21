import {
  ReactNode,
  FC,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from "react";
import { useTheme } from "styled-components";
import { TextSpan } from "../Styled/Text";
import Box from "../Styled/Box";

interface IProps {
  label: string;
  badge?: number;
  children: ReactNode;
}
const BadgeBar: FC<IProps> = (props: IProps) => {
  const theme = useTheme();
  const rowRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);

  // Measure the width the labels need by showing them for the length of a
  // synchronous layout read, so the measurement never depends on whether they
  // are currently hidden and nothing is painted in between.
  const updateCompact = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    row.dataset.measuring = "true";
    const labelsWidth = row.scrollWidth;
    delete row.dataset.measuring;
    setCompact(row.clientWidth < labelsWidth);
  }, []);

  // The labels can change on any render (e.g. "Expand all" / "Collapse all").
  useLayoutEffect(updateCompact);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const observer = new ResizeObserver(updateCompact);
    [row, ...Array.from(row.children)].forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [updateCompact]);

  return (
    <Box
      flex
      column
      styledMargin="0 15px"
      justifySpaceBetween
      whiteSpace="nowrap"
      styledMinHeight="70px"
      verticalCenter
      css={`
        border-top: 1px solid ${theme.darkLighter};
        border-bottom: 1px solid ${theme.darkLighter};
        justify-content: space-evenly;
        align-items: center;
      `}
    >
      <Box>
        <TextSpan textLight uppercase overflowHide overflowEllipsis>
          {props.label} {props.badge !== undefined ? `(${props.badge})` : null}
        </TextSpan>
      </Box>
      <Box
        ref={rowRef}
        flex
        styledWidth="100%"
        css={`
          justify-content: space-between;
          ${
            compact
              ? `&:not([data-measuring]) ${TextSpan} { display: none; }`
              : ""
          }
        `}
      >
        {props.children}
      </Box>
    </Box>
  );
};

export default BadgeBar;
