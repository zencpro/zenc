import { Fragment, type ReactNode } from "react";
import { Text } from "react-native";

import type { CategoryGroup } from "./group-by-category";

export function CategorySections<T>({
  children,
  groups,
}: {
  children: (items: T[], key: string) => ReactNode;
  groups: CategoryGroup<T>[];
}) {
  return (
    <>
      {groups.map((group) => (
        <Fragment key={group.key}>
          {group.title ? (
            <Text accessibilityRole="header" className="text-sm font-sans-semibold uppercase text-neutral-600" testID={`category-${group.key}`}>
              {group.title}
            </Text>
          ) : null}
          {children(group.items, group.key)}
        </Fragment>
      ))}
    </>
  );
}
