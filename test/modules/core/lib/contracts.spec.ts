// deck.gl
// SPDX-License-Identifier: MIT
// Copyright (c) vis.gl contributors

import {test, expect} from 'vitest';
import {Deck, LayerManager, MapView, Widget, Viewport} from '@deck.gl/core';
import {WidgetManager} from '@deck.gl/core/lib/widget-manager';
import {ScatterplotLayer} from '@deck.gl/layers';
import {device} from '@deck.gl/test-utils/vitest';
import type {PickingInfo} from '@deck.gl/core';

type TestWidgetProps = {
  id?: string;
  placement?: string;
  viewId?: string;
};

class TestWidget extends Widget<TestWidgetProps> {
  static defaultProps: Required<TestWidgetProps> = {
    ...Widget.defaultProps,
    id: 'test-widget',
    placement: 'top-left',
    viewId: null
  };

  placement = 'top-left';
  className = 'deck-test-widget';

  constructor(props: TestWidgetProps = {}) {
    super(props);
    this.viewId = props.viewId ?? this.viewId;
    this.placement = props.placement ?? 'top-left';
  }

  onRenderHTML(): void {}
}

const mockDeckInstance = {
  width: 600,
  height: 400
};

async function waitForRender(deck: Deck): Promise<void> {
  await new Promise<void>(resolve => {
    const onAfterRender = deck.props.onAfterRender;
    deck.setProps({
      onAfterRender: (...args) => {
        onAfterRender?.(...args);
        resolve();
      }
    });
  });
}

function createPickingInfo(props = {}): PickingInfo {
  return {
    x: 0,
    y: 0,
    coordinate: [0, 0] as [number, number],
    layer: null,
    viewport: null,
    ...props
  };
}

test('Contract: layer.props Object.freeze protection prevents modification', () => {
  const layer = new ScatterplotLayer({
    id: 'test-layer',
    data: [{position: [0, 0]}],
    opacity: 0.8,
    pickable: true
  });

  expect(() => {
    (layer.props as any).opacity = 1.0;
  }).toThrow();

  expect(layer.props.opacity).toBe(0.8);
});

test('Contract: layerFilter context layer is the same object', async () => {
  const layerManager = new LayerManager(device, {});

  const layer = new ScatterplotLayer({
    id: 'test-layer',
    data: [{position: [0, 0]}],
    opacity: 0.8,
    visible: true,
    pickable: true
  });

  layerManager.setLayers([layer]);

  let receivedLayer: any = null;
  const layerFilter = ({layer: filterLayer}: any) => {
    receivedLayer = filterLayer;
    return true;
  };

  const {default: DrawLayersPass} = await import('@deck.gl/core/passes/draw-layers-pass');
  const layersPass = new DrawLayersPass(device);

  layersPass.render({
    viewports: [new Viewport({id: 'A'})],
    layers: layerManager.getLayers(),
    layerFilter,
    onViewportActive: layerManager.activateViewport,
    onError: (err: Error) => expect(err).toBeFalsy()
  });

  expect(receivedLayer).toBeTruthy();
  expect(receivedLayer.id).toBe('test-layer');
  expect(receivedLayer.props.opacity).toBe(0.8);

  layerManager.finalize();
});

test('Contract: layer-level onHover returns true blocks callbacks', async () => {
  let deckOnHoverCalled = false;
  let widgetOnHoverCalled = false;

  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    viewState: {longitude: 0, latitude: 0, zoom: 12},
    onHover: () => {
      deckOnHoverCalled = true;
    }
  });

  await waitForRender(deck);

  const widget = new TestWidget({id: 'test-widget'});
  // @ts-expect-error accessing private property
  deck.widgetManager.addDefault(widget);
  const originalOnHover = widget.onHover;
  widget.onHover = (info, event) => {
    originalOnHover.call(widget, info, event);
    widgetOnHoverCalled = true;
  };

  const layer = new ScatterplotLayer({
    id: 'test-layer',
    data: [{position: [0, 0]}],
    pickable: true,
    onHover: () => true
  });

  deck.setProps({layers: [layer]});
  await waitForRender(deck);

  const pickingInfo = createPickingInfo({layer});

  deckOnHoverCalled = false;
  widgetOnHoverCalled = false;

  // @ts-expect-error accessing private method
  deck._applyHoverCallbacks({result: [pickingInfo], emptyInfo: createPickingInfo()}, {});

  expect(deckOnHoverCalled).toBe(false);
  expect(widgetOnHoverCalled).toBe(false);

  deck.finalize();
});

test('Contract: layer-level onClick returns true blocks callbacks', async () => {
  let deckOnClickCalled = false;
  let widgetOnClickCalled = false;

  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    viewState: {longitude: 0, latitude: 0, zoom: 12},
    onClick: () => {
      deckOnClickCalled = true;
    }
  });

  await waitForRender(deck);

  const widget = new TestWidget({id: 'test-widget'});
  // @ts-expect-error accessing private property
  deck.widgetManager.addDefault(widget);
  const originalOnClick = widget.onClick;
  widget.onClick = (info, event) => {
    originalOnClick.call(widget, info, event);
    widgetOnClickCalled = true;
  };

  const layer = new ScatterplotLayer({
    id: 'test-layer',
    data: [{position: [0, 0]}],
    pickable: true,
    onClick: () => true
  });

  deck.setProps({layers: [layer]});
  await waitForRender(deck);

  const pickingInfo = createPickingInfo({layer});

  deckOnClickCalled = false;
  widgetOnClickCalled = false;

  // @ts-expect-error accessing private method
  deck._dispatchPickingEvent(pickingInfo, {type: 'click'});

  expect(deckOnClickCalled).toBe(false);
  expect(widgetOnClickCalled).toBe(false);

  deck.finalize();
});

test('Contract: Widget removal cleans up references', () => {
  const container = document.createElement('div');
  // @ts-expect-error partial mock
  const widgetManager = new WidgetManager({deck: mockDeckInstance, parentElement: container});

  const widgetA = new TestWidget({id: 'A'});
  const widgetB = new TestWidget({id: 'B'});

  widgetManager.setProps({widgets: [widgetA, widgetB]});

  expect(widgetA.rootElement).toBeTruthy();
  expect(widgetA.deck).toBeTruthy();
  expect(widgetA.widgetManager).toBeTruthy();
  expect(widgetB.rootElement).toBeTruthy();
  expect(widgetB.deck).toBeTruthy();
  expect(widgetB.widgetManager).toBeTruthy();

  widgetManager.setProps({widgets: [widgetA]});

  expect(widgetB.rootElement).toBeUndefined();
  expect(widgetB.deck).toBeUndefined();
  expect(widgetB.widgetManager).toBeUndefined();

  expect(widgetA.rootElement).toBeTruthy();
  expect(widgetA.deck).toBeTruthy();
  expect(widgetA.widgetManager).toBeTruthy();

  widgetManager.finalize();

  expect(widgetA.rootElement).toBeUndefined();
  expect(widgetA.deck).toBeUndefined();
  expect(widgetA.widgetManager).toBeUndefined();
});

test('Contract: DeckPicker uses layerFilter', async () => {
  const {default: DeckPicker} = await import('@deck.gl/core/lib/deck-picker');

  const deckPicker = new DeckPicker(device);
  const layerManager = new LayerManager(device, {});

  const layer1 = new ScatterplotLayer({
    id: 'layer-1',
    data: [{position: [0, 0]}],
    pickable: true,
    radiusMinPixels: 100
  });

  layerManager.setLayers([layer1]);

  let layerFilterCalled = false;
  const filteredLayerIds: string[] = [];

  deckPicker.setProps({
    layerFilter: ({layer}: any) => {
      layerFilterCalled = true;
      filteredLayerIds.push(layer.id);
      return true;
    }
  });

  const view = new MapView();
  const viewport = view.makeViewport({
    width: 100,
    height: 100,
    viewState: {longitude: 0, latitude: 0, zoom: 1}
  });

  const opts = {
    x: 50,
    y: 50,
    radius: 5,
    layers: layerManager.getLayers(),
    views: {[view.id]: view},
    viewports: [viewport],
    onViewportActive: layerManager.activateViewport,
    effects: []
  };

  deckPicker.pickObject(opts);

  expect(layerFilterCalled).toBe(true);
  expect(filteredLayerIds).toContain('layer-1');

  layerManager.finalize();
  deckPicker.finalize();
});

test('Contract: Controlled viewState is used in viewports', async () => {
  const controlledViewState = {
    longitude: -122.4,
    latitude: 37.8,
    zoom: 10
  };

  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    viewState: controlledViewState
  });

  await waitForRender(deck);

  const viewports = deck.getViewports();
  expect(viewports.length).toBe(1);
  expect(viewports[0].longitude).toBe(controlledViewState.longitude);
  expect(viewports[0].latitude).toBe(controlledViewState.latitude);
  expect(viewports[0].zoom).toBe(controlledViewState.zoom);

  deck.finalize();
});
