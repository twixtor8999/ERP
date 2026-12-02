import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { ASSIGNABLE_SCREENS, type AssignableScreen } from "../constants";

interface ScreenPermissionsPickerProps {
  selectedScreens: string[];
  onChange: (next: string[]) => void;
}

export function ScreenPermissionsPicker({
  selectedScreens,
  onChange,
}: ScreenPermissionsPickerProps) {
  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const scr of ASSIGNABLE_SCREENS) {
      if (
        scr.children?.some(
          (c) =>
            selectedScreens.includes(c.code) ||
            c.actions?.some((a) => selectedScreens.includes(a.code))
        )
      ) {
        initial[scr.code] = true;
      }
    }
    return initial;
  });

  const toggleExpand = (code: string) => {
    setExpandedParents((prev) => ({ ...prev, [code]: !prev[code] }));
  };

  const getAllActionCodes = (scr: AssignableScreen) =>
    (scr.children || []).flatMap((c) => (c.actions || []).map((a) => a.code));

  const toggleParent = (scr: AssignableScreen) => {
    const childCodes = scr.children?.map((c) => c.code) || [];
    const actionCodes = getAllActionCodes(scr);
    const hasParent = selectedScreens.includes(scr.code);
    const hasAnyChild = childCodes.some((c) => selectedScreens.includes(c));

    // Remove parent, child tab codes, and nested action codes first
    const cleaned = selectedScreens.filter(
      (c) => c !== scr.code && !childCodes.includes(c) && !actionCodes.includes(c)
    );

    if (hasParent || hasAnyChild) {
      onChange(cleaned);
    } else {
      onChange([...cleaned, scr.code]);
    }
  };

  const toggleChild = (scr: AssignableScreen, childCode: string) => {
    const children = scr.children || [];
    const childCodes = children.map((c) => c.code);
    const targetChild = children.find((c) => c.code === childCode);
    const targetActionCodes = (targetChild?.actions || []).map((a) => a.code);
    const hasParent = selectedScreens.includes(scr.code);

    // Effective list of currently enabled child codes for this parent
    const currentChildren = hasParent
      ? [...childCodes]
      : childCodes.filter((c) => selectedScreens.includes(c));

    const removingChild = currentChildren.includes(childCode);
    const nextChildren = removingChild
      ? currentChildren.filter((c) => c !== childCode)
      : [...currentChildren, childCode];

    const withoutParentOrChildren = selectedScreens.filter(
      (c) =>
        c !== scr.code &&
        !childCodes.includes(c) &&
        !(removingChild && targetActionCodes.includes(c))
    );

    if (nextChildren.length === 0) {
      onChange(withoutParentOrChildren);
    } else if (nextChildren.length === childCodes.length) {
      // All sub-tabs ticked -> normalize to parent full-access code (preserving any selected actions)
      onChange([...withoutParentOrChildren, scr.code]);
    } else {
      onChange([...withoutParentOrChildren, ...nextChildren]);
    }
  };

  const toggleChildAction = (scr: AssignableScreen, childCode: string, actionCode: string) => {
    const hasAction = selectedScreens.includes(actionCode);
    if (hasAction) {
      onChange(selectedScreens.filter((c) => c !== actionCode));
      return;
    }
    const hasParent = selectedScreens.includes(scr.code);
    const hasChild = selectedScreens.includes(childCode);
    const next = [...selectedScreens, actionCode];
    if (!hasParent && !hasChild) {
      next.push(childCode);
    }
    onChange(next);
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
      {ASSIGNABLE_SCREENS.map((scr) => {
        const children = scr.children || [];
        const hasChildren = children.length > 0;
        const parentChecked = selectedScreens.includes(scr.code);
        const tickedChildrenCount = parentChecked
          ? children.length
          : children.filter((c) => selectedScreens.includes(c.code)).length;
        const isActive = parentChecked || tickedChildrenCount > 0;
        const isExpanded = Boolean(expandedParents[scr.code]);

        return (
          <div
            key={scr.code}
            className={`rounded-xl border transition ${
              isActive
                ? "bg-blue-50 border-blue-300 text-blue-900"
                : "bg-slate-50/40 border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <div className="flex items-center justify-between gap-2 p-3.5">
              <label className="flex items-center gap-3 flex-1 min-w-0 text-sm font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={() => toggleParent(scr)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                />
                <span className="truncate">{scr.title}</span>
              </label>

              {hasChildren && (
                <button
                  type="button"
                  onClick={() => toggleExpand(scr.code)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-white/80 border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-white transition cursor-pointer shrink-0"
                  title="Choose individual tabs"
                >
                  <span>
                    {tickedChildrenCount > 0
                      ? `${tickedChildrenCount}/${children.length}`
                      : "Tabs"}
                  </span>
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>

            {hasChildren && isExpanded && (
              <div className="px-3.5 pb-3 pt-1 border-t border-blue-200/60 space-y-1.5 bg-white/60 rounded-b-xl">
                {children.map((child) => {
                  const childChecked =
                    parentChecked || selectedScreens.includes(child.code);
                  return (
                    <div key={child.code} className="space-y-1">
                      <label
                        className="flex items-center gap-2.5 py-1 px-1.5 rounded-md text-xs font-medium text-slate-700 hover:bg-blue-50/60 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={childChecked}
                          onChange={() => toggleChild(scr, child.code)}
                          className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                        />
                        <span className="truncate">{child.title}</span>
                      </label>
                      {child.actions && child.actions.length > 0 && (
                        <div className="ml-6 pl-2.5 border-l border-blue-200 space-y-1 py-0.5">
                          {child.actions.map((act) => {
                            const actChecked = selectedScreens.includes(act.code);
                            return (
                              <label
                                key={act.code}
                                className="flex items-center gap-2 py-0.5 px-1.5 rounded text-[11px] font-medium text-slate-600 hover:bg-blue-50/60 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={actChecked}
                                  onChange={() => toggleChildAction(scr, child.code, act.code)}
                                  className="w-3 h-3 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                                />
                                <span className="truncate">{act.title}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
