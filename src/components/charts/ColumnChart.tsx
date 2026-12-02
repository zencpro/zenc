import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { G, Line, Path, Text as SvgText } from "react-native-svg";

import { useColors } from "../../lib/design/theme/ThemeProvider";
import { barPath, labelPlacement, niceMax, yTicks } from "./geometry";

// `segments` stack the column from the bottom up (in order); `value` stays the column's total (peak label, tap text).
export type ColumnSegment = { color: string; key: string; value: number };
export type ColumnDatum = { key: string; label: string; segments?: ColumnSegment[]; value: number };

type Props = {
  accessibilityLabel: string;
  color?: string;
  data: ColumnDatum[];
  formatTick?: (value: number) => string;
  formatValue: (value: number) => string;
  height?: number;
  mutedColor?: string;
  testID: string;
};

const LEFT = 34;
const RIGHT = 4;
const TOP = 18;
const BOTTOM = 22;

// One mark per non-zero segment, stacked from the bottom; only the highest one has rounded corners.
function stackedMarks(segments: ColumnSegment[], x: number, width: number, y: (value: number) => number, max: number, plotHeight: number, testID: string) {
  const visible = segments.filter((segment) => segment.value > 0);
  let filled = 0;

  return visible.map((segment, index) => {
    const height = (segment.value / max) * plotHeight;
    const top = y(filled + segment.value);

    filled += segment.value;

    return <Path d={barPath(x, top, width, height, index === visible.length - 1 ? 4 : 0)} fill={segment.color} key={segment.key} testID={`${testID}-${segment.key}`} />;
  });
}

export function ColumnChart({ accessibilityLabel, color: colorProp, data, formatTick = String, formatValue, height = 160, mutedColor, testID }: Props) {
  const colors = useColors();
  const color = colorProp ?? colors.primary[400];
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const plotWidth = Math.max(0, width - LEFT - RIGHT);
  const plotHeight = height - TOP - BOTTOM;
  const slot = data.length ? plotWidth / data.length : 0;
  const barWidth = Math.min(24, Math.max(2, slot - 2));
  const peak = data.reduce((best, d, i) => (d.value > (data[best]?.value ?? -1) ? i : best), 0);
  const labelStep = Math.max(1, Math.ceil(data.length / 8));
  const y = (value: number) => TOP + plotHeight - (value / max) * plotHeight;

  return (
    <View accessibilityLabel={accessibilityLabel} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} testID={testID}>
      <Text className="h-5 text-sm font-sans-medium text-neutral-700" style={{ fontVariant: ["tabular-nums"] }}>
        {selected !== null && data[selected] ? `${data[selected].label}: ${formatValue(data[selected].value)}` : ""}
      </Text>
      {width > 0 ? (
        <View style={{ height, width }}>
        <Svg height={height} width={width}>
          {yTicks(max).map((tick) => (
            <G key={tick}>
              <Line stroke={colors.neutral[200]} strokeWidth={1} x1={LEFT} x2={width - RIGHT} y1={y(tick)} y2={y(tick)} />
              <SvgText fill={colors.neutral[500]} fontSize={10} textAnchor="end" x={LEFT - 6} y={y(tick) + 3}>
                {formatTick(tick)}
              </SvgText>
            </G>
          ))}
          {data.map((d, i) => {
            const barHeight = (d.value / max) * plotHeight;
            const x = LEFT + i * slot + (slot - barWidth) / 2;

            return (
              <G key={d.key}>
                {d.segments ? stackedMarks(d.segments, x, barWidth, y, max, plotHeight, `${testID}-segment-${i}`) : <Path d={barPath(x, y(d.value), barWidth, barHeight, 4)} fill={i === peak ? color : (mutedColor ?? color)} />}
                {i % labelStep === 0 ? (
                  <SvgText fill={colors.neutral[500]} fontSize={10} textAnchor="middle" x={LEFT + i * slot + slot / 2} y={height - 6}>
                    {d.label}
                  </SvgText>
                ) : null}
              </G>
            );
          })}
          {data[peak] && data[peak].value > 0
            ? (() => {
                const text = formatValue(data[peak].value);
                const place = labelPlacement(LEFT + peak * slot + slot / 2, width, LEFT, RIGHT, text.length * 6);

                return (
                  <SvgText fill={colors.neutral[700]} fontSize={10} fontWeight="600" textAnchor={place.anchor} x={place.x} y={y(data[peak].value) - 4}>
                    {text}
                  </SvgText>
                );
              })()
            : null}
        </Svg>
        {/* Hit targets are RN views over the SVG (wider than the mark, so thin bars stay tappable); SVG-level onPress is ignored by the DOM on web. */}
        {data.map((d, i) => (
          <Pressable
            accessibilityLabel={`${d.label}: ${formatValue(d.value)}`}
            accessibilityRole="button"
            key={d.key}
            onPress={() => setSelected(selected === i ? null : i)}
            style={{ height: plotHeight, left: LEFT + i * slot, position: "absolute", top: TOP, width: slot }}
            testID={`${testID}-bar-${i}`}
          />
        ))}
        </View>
      ) : null}
    </View>
  );
}
