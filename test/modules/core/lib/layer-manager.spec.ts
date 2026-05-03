// deck.gl
// SPDX-License-Identifier: MIT
// Copyright (c) vis.gl contributors

/* eslint-disable func-style, no-console, max-len */
import {test, expect} from 'vitest';
import {LayerManager, ScatterplotLayer, Layer, CompositeLayer} from 'deck.gl';
import {device} from '@deck.gl/test-utils/vitest';

class TestLayer extends Layer {
  initializeState() {}
}

TestLayer.layerName = 'TestLayer';

class TestCompositeLayer extends CompositeLayer {
  renderLayers() {
    return [
      new TestLayer({id: `${this.props.id}-sublayer-1`, ...this.getSubLayerProps()}),
      new TestLayer({id: `${this.props.id}-sublayer-2`, ...this.getSubLayerProps()})
    ];
  }
}

TestCompositeLayer.layerName = 'TestCompositeLayer';

const LAYERS = [
  new TestLayer({id: 'primitive'}),
  new TestCompositeLayer({id: 'composite', stroked: true, filled: true})
];

test('LayerManager#constructor', () => {
  expect(LayerManager, 'LayerManager imported').toBeTruthy();

  let layerManager = new LayerManager(device);
  expect(layerManager, 'LayerManager created').toBeTruthy();
  layerManager.finalize();
  console.log('LayerManager finalized');

  layerManager = new LayerManager(null);
  expect(layerManager, 'LayerManager created without GL context').toBeTruthy();
  layerManager.finalize();
  console.log('LayerManager finalized');
});

test('LayerManager#getLayers', () => {
  const layerManager = new LayerManager(device);
  layerManager.setLayers(LAYERS);
  let layers = layerManager.getLayers();
  expect(layers.length, 'LayerManager.getLayers()').toBe(4);
  layers = layerManager.getLayers({layerIds: ['composite']});
  expect(layers.length, 'LayerManager.getLayers()').toBe(3);
  layers = layerManager.getLayers({layerIds: ['non-existent-id']});
  expect(layers.length, 'LayerManager.getLayers()').toBe(0);
});

test('LayerManager#setLayers', () => {
  const stats = {
    initializeCalled: 0,
    updateCalled: 0,
    dataChanged: false,
    propsChanged: false,
    finalizeCalled: 0
  };

  class SubLayer extends Layer {
    initializeState() {
      stats.initializeCalled++;
    }

    updateState({changeFlags}) {
      stats.updateCalled++;
      stats.dataChanged = changeFlags.dataChanged;
      stats.propsChanged = changeFlags.propsChanged;
    }

    finalizeState() {
      stats.finalizeCalled++;
    }
  }

  SubLayer.defaultProps = {
    image: {type: 'object', value: null, async: true}
  };

  const DATA = [];
  const ALT_DATA = [1];
  const IMAGE = {};
  const ALT_IMAGE = {};
  const TEST_CASES = [
    {
      title: 'add layer with empty props',
      layers: [new SubLayer({id: 'primitive'})],
      initialize: true,
      update: true,
      finalize: false,
      dataChanged: true,
      propsChanged: true
    },
    {
      title: 'set data prop',
      layers: [new SubLayer({id: 'primitive', data: DATA})],
      initialize: false,
      update: true,
      finalize: false,
      dataChanged: true,
      propsChanged: false
    },
    {
      title: 'set non-data prop',
      layers: [new SubLayer({id: 'primitive', data: DATA, size: 1})],
      initialize: false,
      update: true,
      finalize: false,
      dataChanged: false,
      propsChanged: true
    },
    {
      title: 'no prop change',
      layers: [new SubLayer({id: 'primitive', data: DATA, size: 1})],
      initialize: false,
      update: false,
      propsChanged: false
    },
    {
      title: 'change data prop',
      layers: [new SubLayer({id: 'primitive', data: ALT_DATA, size: 1})],
      initialize: false,
      update: true,
      finalize: false,
      dataChanged: true,
      propsChanged: false
    },
    {
      title: 'set non-data async prop',
      layers: [new SubLayer({id: 'primitive', data: ALT_DATA, size: 1, image: IMAGE})],
      initialize: false,
      update: true,
      finalize: false,
      dataChanged: false,
      propsChanged: true
    },
    {
      title: 'change non-data async prop',
      layers: [new SubLayer({id: 'primitive', data: ALT_DATA, size: 1, image: ALT_IMAGE})],
      initialize: false,
      update: true,
      finalize: false,
      dataChanged: false,
      propsChanged: true
    },
    {
      title: 'remove layer',
      layers: [],
      initialize: false,
      update: false,
      finalize: true
    }
  ];

  const layerManager = new LayerManager(device);

  TEST_CASES.forEach(testCase => {
    console.log(testCase.title);
    const oldStats = Object.assign({}, stats);
    layerManager.setLayers(testCase.layers);
    expect(
      stats.initializeCalled - oldStats.initializeCalled,
      `${testCase.initialize ? 'should' : 'shoudl not'} initialize layer`
    ).toBe(testCase.initialize ? 1 : 0);
    expect(
      stats.updateCalled - oldStats.updateCalled,
      `${testCase.update ? 'should' : 'shoudl not'} update layer`
    ).toBe(testCase.update ? 1 : 0);
    if (testCase.update) {
      expect(Boolean(stats.dataChanged), 'set dataChanged flag correctly').toBe(
        testCase.dataChanged
      );
      expect(Boolean(stats.propsChanged), 'set propsChanged flag correctly').toBe(
        testCase.propsChanged
      );
    }
    expect(
      stats.finalizeCalled - oldStats.finalizeCalled,
      `${testCase.finalize ? 'should' : 'shoudl not'} finalize layer`
    ).toBe(testCase.finalize ? 1 : 0);
  });
});

test('LayerManager#error handling', () => {
  const errorArgs = [];
  const onError = (error, layer) => errorArgs.push({error, layer});

  class BadLayer extends Layer {
    initializeState() {}

    updateState() {
      if (this.props.throw) {
        throw new Error();
      }
    }
  }

  BadLayer.layerName = 'BadLayer';

  const layerManager = new LayerManager(device);
  layerManager.setProps({onError});

  layerManager.setLayers([
    new ScatterplotLayer({id: 'scatterplot'}),
    new BadLayer({id: 'crash-on-init', throw: true}),
    new BadLayer({id: 'crash-on-update', throw: false})
  ]);

  expect(errorArgs.length, 'onError is called').toBe(1);
  expect(errorArgs[0].layer.id, 'onError is called with correct args').toBe('crash-on-init');

  layerManager.setLayers([
    new ScatterplotLayer({id: 'scatterplot'}),
    new BadLayer({id: 'crash-on-init', throw: true}),
    new BadLayer({id: 'crash-on-update', throw: true})
  ]);

  expect(errorArgs.length, 'onError is called').toBe(2);
  expect(errorArgs[1].layer.id, 'onError is called with correct args').toBe('crash-on-update');
});

test('LayerManager#lifecycle update: new layer initializes, matched layer updates, unmatched layer finalizes', () => {
  const stats = {
    initializeCalled: 0,
    updateCalled: 0,
    finalizeCalled: 0,
    initializedLayers: new Set<string>(),
    updatedLayers: new Set<string>(),
    finalizedLayers: new Set<string>()
  };

  class TrackedLayer extends Layer {
    initializeState() {
      stats.initializeCalled++;
      stats.initializedLayers.add(this.props.id);
    }

    updateState() {
      stats.updateCalled++;
      stats.updatedLayers.add(this.props.id);
    }

    finalizeState() {
      stats.finalizeCalled++;
      stats.finalizedLayers.add(this.props.id);
    }
  }

  TrackedLayer.layerName = 'TrackedLayer';

  const layerManager = new LayerManager(device);

  // Step 1: Add initial layers - new layers initialize and update
  stats.initializeCalled = 0;
  stats.updateCalled = 0;
  stats.finalizeCalled = 0;
  stats.initializedLayers.clear();
  stats.updatedLayers.clear();
  stats.finalizedLayers.clear();

  const layerA = new TrackedLayer({id: 'A'});
  const layerB = new TrackedLayer({id: 'B'});

  layerManager.setLayers([layerA, layerB]);

  expect(stats.initializeCalled, 'Both new layers should initialize').toBe(2);
  expect(stats.initializedLayers.has('A'), 'Layer A initialized').toBe(true);
  expect(stats.initializedLayers.has('B'), 'Layer B initialized').toBe(true);
  expect(stats.updateCalled, 'New layers also call updateState').toBe(2);
  expect(stats.finalizeCalled, 'No finalizations').toBe(0);

  // Step 2: Update with same IDs but no prop changes - should not update
  stats.initializeCalled = 0;
  stats.updateCalled = 0;
  stats.finalizeCalled = 0;
  stats.initializedLayers.clear();
  stats.updatedLayers.clear();
  stats.finalizedLayers.clear();

  const layerA2 = new TrackedLayer({id: 'A'});
  const layerB2 = new TrackedLayer({id: 'B'});

  layerManager.setLayers([layerA2, layerB2]);

  expect(stats.initializeCalled, 'No new initializations for matched layers').toBe(0);
  expect(stats.updateCalled, 'No updates when props unchanged').toBe(0);
  expect(stats.finalizeCalled, 'No finalizations').toBe(0);

  // Step 3: Remove layer B - should finalize, layer A unchanged
  stats.initializeCalled = 0;
  stats.updateCalled = 0;
  stats.finalizeCalled = 0;
  stats.initializedLayers.clear();
  stats.updatedLayers.clear();
  stats.finalizedLayers.clear();

  const layerA3 = new TrackedLayer({id: 'A'});

  layerManager.setLayers([layerA3]);

  expect(stats.initializeCalled, 'No new initializations').toBe(0);
  expect(stats.updateCalled, 'No updates when props unchanged').toBe(0);
  expect(stats.finalizeCalled, 'Layer B should finalize').toBe(1);
  expect(stats.finalizedLayers.has('B'), 'Layer B finalized').toBe(true);

  // Step 4: Add layer C with a different prop - layer C initializes, layer A updates due to prop change
  stats.initializeCalled = 0;
  stats.updateCalled = 0;
  stats.finalizeCalled = 0;
  stats.initializedLayers.clear();
  stats.updatedLayers.clear();
  stats.finalizedLayers.clear();

  const layerA4 = new TrackedLayer({id: 'A', opacity: 0.5});
  const layerC = new TrackedLayer({id: 'C'});

  layerManager.setLayers([layerA4, layerC]);

  expect(stats.initializeCalled, 'Layer C should initialize').toBe(1);
  expect(stats.initializedLayers.has('C'), 'Layer C initialized').toBe(true);
  expect(stats.updateCalled, 'Layer A should update (prop changed)').toBe(2);
  expect(stats.updatedLayers.has('A'), 'Layer A updated').toBe(true);
  expect(stats.updatedLayers.has('C'), 'Layer C also updates after init').toBe(true);
  expect(stats.finalizeCalled, 'No finalizations').toBe(0);

  layerManager.finalize();
});
