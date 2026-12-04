// Fragment shader functions to calculate signed distance
// https://iquilezles.org/articles/distfunctions2d/
// ellipse: https://www.shadertoy.com/view/4lsXDN 

/**
 * param p - point
 * float r - circle radius, eg 0.5 for unit circle
 */
export const circleSD = `
  float circleSD(vec2 p, float r) {
    return distance(vec2(0), p) - r; // signed distance
  }
`;

/**
 * param p - point
 * param b - b.x = half width, b.y = half height
 */
export const rectangleSD = `
  float rectangleSD(vec2 p, vec2 b) {
    vec2 d = abs(p)-b;
    return distance(vec2(0),max(d,0.0)) + min(max(d.x,d.y),0.0);
  }
`;

/**
 * param p - point
 * param b - b.x = half width, b.y = half height
 * param cr - vector of corner radiuses
 */
export const roundRectangleSD = `
  float roundRectangleSD(vec2 p, vec2 b, vec4 cr) {
    cr.xy = (p.x > 0.0) ? cr.xy : cr.zw;
    cr.x  = (p.y > 0.0) ? cr.x  : cr.y;
    vec2 q = abs(p) - b + cr.x;
    return min(max(q.x, q.y), 0.0) + distance(vec2(0), max(q, 0.0)) - cr.x;
  }
`;

/**
 * Convex polygon, the max of the distances to each edge's line.
 * Outside the polygon the iso-lines have mitered corners, like a canvas stroke with lineJoin 'miter'.
 * param p - point
 * param v - vertices in either winding order, zero-length edges are skipped
 * param n - number of vertices used in v
 */
export const convexPolygonSD = `
  float convexPolygonSD(vec2 p, vec2 v[6], int n) {
    vec2 c = vec2(0.0);
    for(int i = 0; i < n; i++) {
      c += v[i];
    }
    c /= float(n);

    float d = -1e10;
    for(int i = 0; i < n; i++) {
      vec2 a = v[i];
      vec2 e = v[(i + 1) % n] - a;
      if(dot(e, e) == 0.0) {
        continue;
      }
      vec2 normal = normalize(vec2(e.y, -e.x));
      if(dot(c - a, normal) > 0.0) {
        normal = -normal; // point away from the inside
      }
      d = max(d, dot(p - a, normal));
    }
    return d;
  }
`;

/**
 * Any simple polygon, exact euclidean distance.
 * param p - point
 * param v - vertices
 * param n - number of vertices used in v
 */
export const polygonSD = `
  float polygonSD(vec2 p, vec2 v[6], int n) {
    float d = dot(p - v[0], p - v[0]);
    float s = 1.0;
    for(int i = 0, j = n - 1; i < n; j = i, i++) {
      vec2 e = v[j] - v[i];
      vec2 w = p - v[i];
      vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
      d = min(d, dot(b, b));
      bvec3 cond = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
      if(all(cond) || all(not(cond))) {
        s *= -1.0;
      }
    }
    return s * sqrt(d);
  }
`;

/**
 * The 'triangle-backcurve' arrow shape in arrow units: the sides of the triangle (-0.15,-0.3) (0,0) (0.15,-0.3),
 * closed by the quadratic curve from (0.15,-0.3) through control point (0,-0.15) to (-0.15,-0.3).
 * That curve is the parabola y = -0.3 + 0.075 * (1 - (x / 0.15)^2).
 * param p - point
 */
export const arrowBackcurveSD = `
  float arrowBackcurveSD(vec2 p) {
    float sides = dot(vec2(abs(p.x), p.y), normalize(vec2(0.3, 0.15)));
    float f = -0.3 + 0.075 * (1.0 - p.x * p.x / 0.0225) - p.y; // negative above the curve
    vec2 grad = vec2(-0.15 * p.x / 0.0225, -1.0);
    return max(sides, f / length(grad));
  }
`;

/**
 * param p - point
 * param ab - a.x = horizontal radius, a.y = vertical radius
 */
export const ellipseSD = `
  float ellipseSD(vec2 p, vec2 ab) {
    p = abs( p ); // symmetry

    // find root with Newton solver
    vec2 q = ab*(p-ab);
    float w = (q.x<q.y)? 1.570796327 : 0.0;
    for( int i=0; i<5; i++ ) {
      vec2 cs = vec2(cos(w),sin(w));
      vec2 u = ab*vec2( cs.x,cs.y);
      vec2 v = ab*vec2(-cs.y,cs.x);
      w = w + dot(p-u,v)/(dot(p-u,u)+dot(v,v));
    }
    
    // compute final point and distance
    float d = length(p-ab*vec2(cos(w),sin(w)));
    
    // return signed distance
    return (dot(p/ab,p/ab)>1.0) ? d : -d;
  }
`;

