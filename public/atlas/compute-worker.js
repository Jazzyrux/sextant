'use strict';
// Reuse the exact same distance function as sequential execution.
importScripts('./compute.js'+self.location.search);
self.onmessage=({data:{id,xy,origin,limits}})=>{
  const counts=self.atlasComputeChunk(xy,origin,limits);
  self.postMessage({id,counts});
};
