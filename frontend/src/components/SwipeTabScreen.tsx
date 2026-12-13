import { PropsWithChildren, useMemo, useRef } from 'react';
import { PanResponder, View } from 'react-native';

const TAB_ORDER = ['dashboard', 'ingredients', 'products', 'recipes', 'simulator', 'bazar', 'reports'];

/** Only claim deliberate horizontal drags; vertical lists keep their scroll gesture. */
export function SwipeTabScreen({ children, routeName, onNavigate }: PropsWithChildren<{
  routeName: string;
  onNavigate: (name: string) => void;
}>) {
  const latest = useRef({ routeName, onNavigate });
  latest.current = { routeName, onNavigate };
  const vertical = useRef(false);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: () => { vertical.current = false; return false; },
    onMoveShouldSetPanResponderCapture: (_, gesture) => {
      if (Math.abs(gesture.dy) > 16) vertical.current = true;
      return !vertical.current && gesture.numberActiveTouches === 1 && Math.abs(gesture.dx) > 32 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 2;
    },
    onPanResponderRelease: (_, gesture) => {
      if (Math.abs(gesture.dx) < 64 || Math.abs(gesture.dy) > 40) return;
      const current = TAB_ORDER.indexOf(latest.current.routeName);
      if (current < 0) return;
      const next = current + (gesture.dx < 0 ? 1 : -1);
      if (next >= 0 && next < TAB_ORDER.length) latest.current.onNavigate(TAB_ORDER[next]);
    },
    onPanResponderTerminationRequest: () => true,
  }), []);
  return <View style={{ flex: 1 }} {...responder.panHandlers}>{children}</View>;
}
