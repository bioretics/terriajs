import Cartesian2 from "terriajs-cesium/Source/Core/Cartesian2";
import GeometryInstance from "terriajs-cesium/Source/Core/GeometryInstance";
import Rectangle from "terriajs-cesium/Source/Core/Rectangle";
import RectangleGeometry from "terriajs-cesium/Source/Core/RectangleGeometry";
import ClassificationType from "terriajs-cesium/Source/Scene/ClassificationType";
import EllipsoidSurfaceAppearance from "terriajs-cesium/Source/Scene/EllipsoidSurfaceAppearance";
import GroundPrimitive from "terriajs-cesium/Source/Scene/GroundPrimitive";
import Material from "terriajs-cesium/Source/Scene/Material";
import TextureMagnificationFilter from "terriajs-cesium/Source/Renderer/TextureMagnificationFilter";
import TextureMinificationFilter from "terriajs-cesium/Source/Renderer/TextureMinificationFilter";
import { FloodGrid } from "../../Core/water/floodGrid";

export interface FloodImage {
  grid: FloodGrid;
  image: HTMLCanvasElement;
  maximumRise: number;
}

const SHADER = `
float waterDepth(vec2 cell) {
  vec2 st = (clamp(cell, vec2(0.0), gridSize - 1.0) + 0.5) / gridSize;
  vec3 bytes = floor(texture(floodImage, st).rgb * 255.0 + 0.5);
  float threshold = bytes.r * 16.0 + floor(bytes.g / 16.0);
  if (threshold > 4094.5) {
    return -1.0;
  }
  float missing = threshold * maximumRise / 4094.0 - waterRise;
  if (missing > 0.005) {
    return max(-missing, -1.0);
  }
  float deepest = (mod(bytes.g, 16.0) * 256.0 + bytes.b) / 100.0;
  return max(deepest - maximumRise + waterRise, 0.01);
}

czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material material = czm_getDefaultMaterial(materialInput);
  float globeDepth = czm_unpackDepth(texture(czm_globeDepthTexture, gl_FragCoord.xy / czm_viewport.zw));
  vec4 eye = czm_windowToEyeCoordinates(gl_FragCoord.xy, globeDepth);
  vec3 position = (czm_inverseView * vec4(eye.xyz / eye.w, 1.0)).xyz;
  float longitude = atan(
    meridian.x * position.y - meridian.y * position.x,
    dot(meridian, position.xy)
  );
  float latitude = atan(position.z, length(position.xy) * 0.99330562);
  vec2 cell = (vec2(longitude, latitude) - southWest) / extent * gridSize - 0.5;
  vec2 corner = floor(cell);
  vec2 f = cell - corner;
  float depth = mix(
    mix(waterDepth(corner), waterDepth(corner + vec2(1.0, 0.0)), f.x),
    mix(waterDepth(corner + vec2(0.0, 1.0)), waterDepth(corner + vec2(1.0, 1.0)), f.x),
    f.y
  );
  material.diffuse = mix(vec3(0.42, 0.72, 0.9), vec3(0.03, 0.17, 0.45), clamp(depth / 4.0, 0.0, 1.0));
  material.alpha = depth > 0.0 ? opacity : 0.0;
  return material;
}
`;

export default function createFloodPrimitive({
  grid,
  image,
  maximumRise
}: FloodImage): GroundPrimitive {
  const rectangle = Rectangle.fromDegrees(
    grid.west,
    grid.south,
    grid.east,
    grid.north
  );
  const meridian = (rectangle.west + rectangle.east) / 2;
  return new GroundPrimitive({
    geometryInstances: new GeometryInstance({
      geometry: new RectangleGeometry({
        rectangle,
        vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT
      })
    }),
    appearance: new EllipsoidSurfaceAppearance({
      flat: true,
      material: new Material({
        translucent: true,
        minificationFilter: TextureMinificationFilter.NEAREST,
        magnificationFilter: TextureMagnificationFilter.NEAREST,
        fabric: {
          uniforms: {
            floodImage: image,
            gridSize: new Cartesian2(grid.columns, grid.rows),
            meridian: new Cartesian2(Math.cos(meridian), Math.sin(meridian)),
            southWest: new Cartesian2(
              rectangle.west - meridian,
              rectangle.south
            ),
            extent: new Cartesian2(rectangle.width, rectangle.height),
            maximumRise,
            waterRise: 0,
            opacity: 1
          },
          source: SHADER
        }
      })
    }),
    classificationType: ClassificationType.TERRAIN,
    allowPicking: false
  });
}
