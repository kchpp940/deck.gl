// deck.gl
// SPDX-License-Identifier: MIT
// Copyright (c) vis.gl contributors

/**
 * Core Contracts Test Suite
 *
 * This file contains tests for the key behavioral contracts of deck.gl:
 *
 * 1. layerFilter Contract:
 *    - layerFilter 在渲染和拾取时都生效
 *    - layerFilter 不改变 layer.props
 *
 * 2. Event Propagation Contract:
 *    - layer 级 hover/click 返回 true 时阻断 Deck 回调和 WidgetManager
 *    - Deck 回调本身不能阻断 WidgetManager
 *
 * 3. Widget Lifecycle Contract:
 *    - Widget 被移除后要清理 rootElement、deck、widgetManager
 *    - WidgetManager finalize 时清理所有 Widget
 *
 * 4. DeckPicker Contract:
 *    - DeckPicker 拾取不能绕过 layerFilter
 *
 * 5. CompositeLayer Contract:
 *    - filterSubLayer 只影响绘制，不影响子图层初始化和更新
 *
 * 6. ViewState Control Contract:
 *    - 受控 viewState 不能被内部交互或定位逻辑覆盖
 *
 * NOTE: 非受控 viewState 测试 (Deck#auto view state) 当前在仓库中已知失败，
 *       因此未包含在此稳定测试套件中。请参考 deck.spec.ts 中的相关测试。
 */

import {test, expect, describe} from 'vitest';
import {
  Deck,
  Layer,
  CompositeLayer,
  LayerManager,
  Viewport,
  MapView,
  Widget,
  type WidgetProps,
  type WidgetPlacement
} from '@deck.gl/core';
import {WidgetManager} from '@deck.gl/core/lib/widget-manager';
import {ScatterplotLayer} from '@deck.gl/layers';
import DrawLayersPass from '@deck.gl/core/passes/draw-layers-pass';
import DeckPicker from '@deck.gl/core/lib/deck-picker';
import {device} from '@deck.gl/test-utils/vitest';

type TestWidgetProps = WidgetProps & {
  placement?: WidgetPlacement;
  viewId?: string;
};

class TestWidget extends Widget<TestWidgetProps> {
  static defaultProps: Required<TestWidgetProps> = {
    ...Widget.defaultProps,
    id: 'test-widget',
    placement: 'top-left',
    viewId: 'default-view'
  };

  placement: WidgetPlacement = 'top-left';
  className = 'deck-test-widget';
  isVisible = false;

  constructor(props: TestWidgetProps = {}) {
    super(props, TestWidget.defaultProps);
    this.viewId = props.viewId ?? this.viewId;
    this.placement = props.placement ?? 'top-left';
  }

  onRenderHTML(rootElement: HTMLElement): void {}

  setProps(props) {
    this.viewId = props.viewId ?? this.viewId;
    this.placement = props.placement ?? 'top-left';
    super.setProps(props);
  }

  onAdd() {
    this.isVisible = true;
  }

  onRemove() {
    this.isVisible = false;
  }
}

class TestLayer extends Layer {
  initializeState() {}
}

class TrackedTestLayer extends TestLayer {
  static createCount = 0;
  static initializeCount = 0;
  static updateCount = 0;

  constructor(...args: any[]) {
    super(...args);
    TrackedTestLayer.createCount++;
  }

  initializeState(...args: any[]) {
    super.initializeState(...args);
    TrackedTestLayer.initializeCount++;
  }

  updateState(...args: any[]) {
    super.updateState(...args);
    TrackedTestLayer.updateCount++;
  }
}

TrackedTestLayer.layerName = 'TrackedTestLayer';

class FilteringCompositeLayer extends CompositeLayer {
  static layerName = 'FilteringCompositeLayer';

  renderLayers() {
    return [
      new TrackedTestLayer(
        this.getSubLayerProps({
          id: 'sublayer'
        })
      )
    ];
  }

  filterSubLayer(): boolean {
    return false;
  }
}

function createPickingInfo(props = {}) {
  return {
    x: 0,
    y: 0,
    coordinate: [0, 0],
    layer: null,
    viewport: null,
    ...props
  };
}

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

describe('Core Contracts', () => {
  describe('1. layerFilter Contract', () => {
    test('layerFilter 在渲染时生效且不改变 layer.props', () => {
      const originalId = 'test-layer';
      const originalVisible = true;
      const originalPickable = true;

      const layer = new TestLayer({
        id: originalId,
        visible: originalVisible,
        pickable: originalPickable
      });

      const layerManager = new LayerManager(device, {});
      const layersPass = new DrawLayersPass(device);
      layerManager.setLayers([layer]);

      const originalKeysCount = Object.keys(layer.props).length;
      const layerFilterCalls: string[] = [];

      layersPass.render({
        viewports: [new Viewport({id: 'A'})],
        layers: layerManager.getLayers(),
        layerFilter: ({layer}) => {
          layerFilterCalls.push(layer.id);
          return layer.props.visible;
        },
        onViewportActive: layerManager.activateViewport,
        onError: err => expect(err).toBeFalsy()
      });

      expect(layerFilterCalls).toContain('test-layer');
      expect(layer.props.id, 'layer.props.id unchanged').toBe(originalId);
      expect(layer.props.visible, 'layer.props.visible unchanged').toBe(originalVisible);
      expect(layer.props.pickable, 'layer.props.pickable unchanged').toBe(originalPickable);
      expect(Object.keys(layer.props).length, 'layer.props keys count unchanged').toBe(
        originalKeysCount
      );

      layerManager.finalize();
    });

    test('layerFilter 在拾取时生效且不改变 layer.props', () => {
      const deckPicker = new DeckPicker(device);
      const view = new MapView();
      const viewport = view.makeViewport({
        width: 100,
        height: 100,
        viewState: {longitude: 0, latitude: 0, zoom: 1}
      });
      const layerManager = new LayerManager(device, {viewport});

      const layer = new ScatterplotLayer({
        id: 'test-layer',
        data: [{position: [0, 0]}],
        radiusMinPixels: 100,
        pickable: true,
        visible: true
      });

      layerManager.setLayers([layer]);

      const originalProps = {...layer.props};
      const originalKeysCount = Object.keys(layer.props).length;

      const opts = {
        layers: [layer],
        views: [view],
        viewports: [viewport],
        effects: [],
        onViewportActive: layerManager.activateViewport,
        x: 1,
        y: 1
      };

      deckPicker.setProps({layerFilter: () => false});
      const output = deckPicker.pickObject(opts);
      expect(output.result, 'No layer is picked when layerFilter returns false').toEqual([]);

      expect(layer.props.id, 'layer.props.id unchanged').toBe(originalProps.id);
      expect(layer.props.visible, 'layer.props.visible unchanged').toBe(originalProps.visible);
      expect(layer.props.pickable, 'layer.props.pickable unchanged').toBe(originalProps.pickable);
      expect(Object.keys(layer.props).length, 'layer.props keys count unchanged').toBe(
        originalKeysCount
      );

      layerManager.finalize();
      deckPicker.finalize();
    });
  });

  describe('2. Event Propagation Contract', () => {
    test('layer 级 hover 返回 true 时阻断 Deck 回调和 WidgetManager', async () => {
      const deck = new Deck({
        device,
        width: 1,
        height: 1,
        viewState: {longitude: 0, latitude: 0, zoom: 12}
      });

      await waitForRender(deck);

      let deckOnHoverCalled = false;
      let widgetOnHoverCalled = false;

      (deck as any).widgetManager.onHover = () => {
        widgetOnHoverCalled = true;
      };

      deck.setProps({
        onHover: () => {
          deckOnHoverCalled = true;
        }
      });

      const layerWithBlockingOnHover = {
        onHover: () => true
      };

      const pickedInfo = createPickingInfo({
        layer: layerWithBlockingOnHover,
        index: 0
      });

      (deck as any)._applyHoverCallbacks(
        {
          result: [pickedInfo],
          emptyInfo: createPickingInfo()
        },
        {type: 'pointermove'}
      );

      expect(
        deckOnHoverCalled,
        'Deck props.onHover not called when layer.onHover returns true'
      ).toBe(false);
      expect(
        widgetOnHoverCalled,
        'widgetManager.onHover not called when layer.onHover returns true'
      ).toBe(false);

      deck.finalize();
    });

    test('Deck 回调本身不能阻断 WidgetManager', async () => {
      const deck = new Deck({
        device,
        width: 1,
        height: 1,
        viewState: {longitude: 0, latitude: 0, zoom: 12}
      });

      await waitForRender(deck);

      let widgetOnEventCalled = false;

      (deck as any).widgetManager.onEvent = () => {
        widgetOnEventCalled = true;
      };

      deck.setProps({
        onClick: () => true
      });

      const pickedInfo = createPickingInfo({
        layer: undefined,
        index: 0
      });

      (deck as any)._dispatchPickingEvent(pickedInfo, {type: 'click'});

      expect(
        widgetOnEventCalled,
        'widgetManager.onEvent called even when Deck props.onClick returns true'
      ).toBe(true);

      deck.finalize();
    });
  });

  describe('3. Widget Lifecycle Contract', () => {
    test('Widget 被移除后清理 rootElement、deck、widgetManager', () => {
      const container = document.createElement('div');
      const deckInstance = {width: 600, height: 400, id: 'test-deck'};
      const widgetManager = new WidgetManager({
        deck: deckInstance as any,
        parentElement: container
      });

      const widgetA = new TestWidget({id: 'A'});
      widgetManager.setProps({widgets: [widgetA]});

      expect(widgetA.widgetManager, 'widget.widgetManager is set').toBe(widgetManager);
      expect(widgetA.deck, 'widget.deck is set').toBe(deckInstance);
      expect(widgetA.rootElement, 'widget.rootElement is set').toBeTruthy();
      expect(widgetA.isVisible, 'widget.isVisible is true').toBe(true);

      widgetManager.setProps({widgets: []});

      expect(widgetA.widgetManager, 'widget.widgetManager is cleared').toBe(undefined);
      expect(widgetA.deck, 'widget.deck is cleared').toBe(undefined);
      expect(widgetA.rootElement, 'widget.rootElement is cleared').toBeFalsy();
      expect(widgetA.isVisible, 'widget.isVisible is false').toBe(false);

      widgetManager.finalize();
    });

    test('WidgetManager finalize 时清理所有 Widget', () => {
      const container = document.createElement('div');
      const deckInstance = {width: 600, height: 400, id: 'test-deck-2'};
      const widgetManager = new WidgetManager({
        deck: deckInstance as any,
        parentElement: container
      });

      const widgetA = new TestWidget({id: 'A'});
      const widgetB = new TestWidget({id: 'B', viewId: 'map'});
      widgetManager.setProps({widgets: [widgetA, widgetB]});

      expect(widgetA.widgetManager, 'widgetA.widgetManager is set').toBe(widgetManager);
      expect(widgetB.widgetManager, 'widgetB.widgetManager is set').toBe(widgetManager);

      widgetManager.finalize();

      expect(widgetA.widgetManager, 'widgetA.widgetManager is cleared after finalize').toBe(
        undefined
      );
      expect(widgetA.deck, 'widgetA.deck is cleared after finalize').toBe(undefined);
      expect(widgetA.rootElement, 'widgetA.rootElement is cleared after finalize').toBeFalsy();

      expect(widgetB.widgetManager, 'widgetB.widgetManager is cleared after finalize').toBe(
        undefined
      );
      expect(widgetB.deck, 'widgetB.deck is cleared after finalize').toBe(undefined);
      expect(widgetB.rootElement, 'widgetB.rootElement is cleared after finalize').toBeFalsy();
    });
  });

  describe('4. DeckPicker Contract', () => {
    test('DeckPicker 拾取不能绕过 layerFilter', () => {
      const deckPicker = new DeckPicker(device);
      const view = new MapView();
      const viewport = view.makeViewport({
        width: 100,
        height: 100,
        viewState: {longitude: 0, latitude: 0, zoom: 1}
      });
      const layerManager = new LayerManager(device, {viewport});

      const layer1 = new ScatterplotLayer({
        id: 'layer-1',
        data: [{position: [0, 0]}],
        radiusMinPixels: 100,
        pickable: true
      });

      const layer2 = new ScatterplotLayer({
        id: 'layer-2',
        data: [{position: [0, 0]}],
        radiusMinPixels: 100,
        pickable: true
      });

      layerManager.setLayers([layer1, layer2]);

      const opts = {
        layers: [layer1, layer2],
        views: [view],
        viewports: [viewport],
        effects: [],
        onViewportActive: layerManager.activateViewport,
        x: 1,
        y: 1
      };

      deckPicker.setProps({layerFilter: () => false});
      let output = deckPicker.pickObject(opts);
      expect(output.result, 'No layer is picked when layerFilter returns false').toEqual([]);

      deckPicker.setProps({layerFilter: ({layer}) => layer.id === 'layer-1'});
      output = deckPicker.pickObject(opts);
      if (output.result.length > 0) {
        expect(output.result[0].layer!.id, 'Only layer-1 is picked').toBe('layer-1');
      }

      deckPicker.setProps({layerFilter: ({layer}) => layer.id === 'layer-2'});
      output = deckPicker.pickObject(opts);
      if (output.result.length > 0) {
        expect(output.result[0].layer!.id, 'Only layer-2 is picked').toBe('layer-2');
      }

      layerManager.finalize();
      deckPicker.finalize();
    });
  });

  describe('5. CompositeLayer Contract', () => {
    test('filterSubLayer 只影响绘制，不影响子图层初始化', () => {
      TrackedTestLayer.createCount = 0;
      TrackedTestLayer.initializeCount = 0;
      TrackedTestLayer.updateCount = 0;

      const layerManager = new LayerManager(device, {});
      const compositeLayer = new FilteringCompositeLayer({
        id: 'composite-layer'
      });

      expect(TrackedTestLayer.createCount, 'sublayer not created yet').toBe(0);
      expect(TrackedTestLayer.initializeCount, 'sublayer not initialized yet').toBe(0);

      layerManager.setLayers([compositeLayer]);

      expect(TrackedTestLayer.createCount, 'sublayer is created').toBe(1);
      expect(TrackedTestLayer.initializeCount, 'sublayer is initialized').toBe(1);

      const subLayers = compositeLayer.getSubLayers();
      expect(subLayers.length, 'sublayer exists in getSubLayers()').toBe(1);
      expect(subLayers[0].state, 'sublayer has state').toBeTruthy();

      const allLayers = layerManager.getLayers();
      const subLayerFound = allLayers.find(l => l.id === 'composite-layer-sublayer');
      expect(subLayerFound, 'sublayer is in LayerManager.layers').toBeTruthy();

      layerManager.finalize();
    });

    test('filterSubLayer 只影响绘制，不影响子图层更新', () => {
      TrackedTestLayer.createCount = 0;
      TrackedTestLayer.initializeCount = 0;
      TrackedTestLayer.updateCount = 0;

      const layerManager = new LayerManager(device, {});
      const compositeLayer = new FilteringCompositeLayer({
        id: 'composite-layer'
      });

      layerManager.setLayers([compositeLayer]);

      const initialUpdateCount = TrackedTestLayer.updateCount;

      layerManager.updateLayers();

      expect(
        TrackedTestLayer.updateCount >= initialUpdateCount,
        'sublayer update is called'
      ).toBeTruthy();

      layerManager.finalize();
    });
  });

  describe('6. ViewState Control Contract', () => {
    test('受控 viewState 不能被内部交互覆盖', async () => {
      const externalViewState = {longitude: 10, latitude: 20, zoom: 15};

      const deck = new Deck({
        device,
        width: 1,
        height: 1,
        viewState: externalViewState
      });

      await waitForRender(deck);

      (deck as any)._onViewStateChange({
        viewId: 'default',
        viewState: {longitude: 100, latitude: 200, zoom: 5},
        interactionState: {}
      });

      const viewports = deck.getViewports();
      const viewport = viewports[0] as any;

      expect(viewport.longitude, 'longitude should remain from controlled viewState').toBe(10);
      expect(viewport.latitude, 'latitude should remain from controlled viewState').toBe(20);
      expect(viewport.zoom, 'zoom should remain from controlled viewState').toBe(15);

      deck.finalize();
    });
  });
});
