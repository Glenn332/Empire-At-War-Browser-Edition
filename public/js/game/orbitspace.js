// Loaded in the space frame so the renderer and all its geometry use the same typed arrays.
import * as THREE from 'three';
import { db } from '../gamedata.js';
import { orderMove } from './orders.js';
import { TroopBay } from './troopbay.js';
import { loadModel, lighting, planetLighting } from '../model.js';
import { drawMap } from './spacemenus.js';
import { HyperView } from './orbithyper.js';

window.orbitalSpace = { THREE, db, orderMove, TroopBay, loadModel, lighting, planetLighting, drawMap, HyperView };
