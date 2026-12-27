// The theatre behind the page. It only ever reads the voice level: nothing in the recording path waits for it.
// If 3D is missing, slow or lost, the CSS curtain underneath keeps showing and still answers the voice.
const gsap = window.gsap;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const HISTORY = 64, FLOOR = -1.5, LAMPS = 20, HALF_VIEW = Math.tan(Math.PI / 12);

// open: gap between the curtains. spot: light on the cloth, kept low wherever text sits on it.
const MODES = {
  intro: { open: .035, spot: 34, foot: 1.5, taper: 1 },
  closed: { open: 0, spot: 12, foot: .2, taper: 0 },
  ready: { open: .012, spot: 20, foot: .6, taper: 1 },
  recording: { open: .05, spot: 26, foot: .9, taper: 0 },
  review: { open: .03, spot: 20, foot: .7, taper: 0 },
  open: { open: .95, spot: 34, foot: .9, taper: 0 },
};

export function createStage({ canvas, question, dock }) {
  const root = document.body;
  let mode = 'intro', lit = 0, level = 0, scene = null;

  function show(nextMode, nextLit) {
    const gained = nextLit === lit + 1;
    mode = nextMode;
    lit = nextLit;
    root.style.setProperty('--open', MODES[mode].open);
    scene?.show(gained);
  }

  import('./vendor/three.min.js').then(THREE => build(THREE)).then(built => {
    scene = built;
    scene.show(false);
    root.dataset.stage = '3d';
  }).catch(() => {});

  function fallBack() {
    scene?.stop();
    scene = null;
    root.dataset.stage = 'css';
  }

  async function build(THREE) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    let ratio = Math.min(devicePixelRatio, 2);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const world = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, .1, 100);
    camera.position.set(0, .1, 10);
    camera.lookAt(0, 0, 0);
    world.add(new THREE.HemisphereLight('#fff4e2', '#1b2a1c', .22));

    const uniforms = {
      hist: { value: new Float32Array(HISTORY) }, touch: { value: new Float32Array(3) },
      open: { value: 0 }, live: { value: 0 }, time: { value: 0 }, taper: { value: 1 }, wing: { value: 2.6 }, hem: { value: 4 }, breeze: { value: 1 },
    };
    for (const valance of [false, true]) for (const side of [1, -1]) world.add(curtain(THREE, uniforms, side, valance));
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(20, 9), new THREE.ShaderMaterial(BACKDROP));
    backdrop.position.z = -1.6;
    const boards = new THREE.Mesh(new THREE.PlaneGeometry(20, 10), new THREE.ShaderMaterial({ ...BOARDS, uniforms }));
    boards.rotation.x = -Math.PI / 2;
    boards.position.set(0, FLOOR, 3.4);
    world.add(backdrop, boards);

    const lamps = footlights(THREE, world);
    const spot = new THREE.SpotLight('#fff1d8', 0, 0, .8, 1, 1.5);
    spot.position.set(-3.5, 6, 6.5);
    world.add(spot, spot.target);
    const feet = [-.8, 0, .8].map(x => {
      const light = new THREE.PointLight('#ffb27f', 0, 5, 1.7);
      light.position.set(x, FLOOR + .15, 1.7);
      world.add(light);
      return light;
    });
    const spill = new THREE.PointLight('#ffb884', 0, 8, 1.5);
    spill.position.set(0, -.6, -.5);
    world.add(spill);

    const pose = { open: 0, taper: 1, spot: 0, foot: 0, hem: 4.2, shift: 0, sweep: 0, touch: 0, breeze: 1 };
    let width = 0, height = 0, still = 0;

    // Keeps the row of lights just above the buttons, and the valance just below the question.
    function fit(duration = .45) {
      still = 0;
      if (innerWidth !== width || innerHeight !== height) {
        width = innerWidth;
        height = innerHeight;
        renderer.setPixelRatio(ratio);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        uniforms.wing.value = Math.max(2.6, 10 * HALF_VIEW * camera.aspect * 1.08);
      }
      const shift = .845 * height - (dock.getBoundingClientRect().top - 26);
      const textBottom = question.hidden ? 0 : Math.min(question.getBoundingClientRect().bottom + 20, dock.getBoundingClientRect().top - 72);
      const hem = question.hidden ? 4.2 : (height / 2 - textBottom - shift) * 9.2 * HALF_VIEW / (height / 2);
      move({ shift, hem }, duration);
    }

    function move(to, duration = .45) {
      gsap.to(pose, { ...to, duration: calm.matches ? 0 : duration, ease: 'power3.inOut', overwrite: 'auto' });
    }

    const observer = new ResizeObserver(() => fit());
    observer.observe(question);
    observer.observe(dock);
    const onResize = () => fit(0);
    addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onResize);

    // A finger on the page presses into the cloth.
    function onPointer(event) {
      if (calm.matches) return;
      const perPixel = 10 * HALF_VIEW / (height / 2);
      uniforms.touch.value[0] = (event.clientX - width / 2) * perPixel;
      uniforms.touch.value[1] = (height / 2 - event.clientY - pose.shift) * perPixel;
      gsap.to(pose, { touch: 1, duration: .18, ease: 'power2.out', overwrite: 'auto' });
      gsap.to(pose, { touch: 0, duration: .7, delay: .18, ease: 'power2.out' });
    }
    addEventListener('pointerdown', onPointer, { passive: true });

    function present(gained) {
      const target = MODES[mode];
      fit();
      move({ open: target.open, taper: target.taper, spot: target.spot, foot: target.foot });
      gsap.fromTo(pose, { breeze: 1 }, { breeze: 0, duration: calm.matches ? 0 : 4, ease: 'sine.in', overwrite: 'auto' });
      if (!gained || calm.matches) return;
      gsap.fromTo(lamps[lit - 1], { flare: 3 }, { flare: 1, duration: .8, ease: 'expo.out' });
      if (mode === 'open') return;
      gsap.timeline().to(pose, { sweep: .62, duration: .32, ease: 'power3.out' }).to(pose, { sweep: 0, duration: .5, ease: 'power3.inOut' });
    }

    let smooth = 0, sampled = 0, last = 0, average = 16, frames = 0, running = true;
    function frame(now) {
      if (!running) return;
      requestAnimationFrame(frame);
      const elapsed = now - last;
      last = now;
      if (elapsed < 1000) guard(elapsed);
      if (!running) return;
      const dt = Math.min(.05, elapsed / 1000);
      const target = calm.matches ? level * .3 : level;
      smooth += (target - smooth) * (1 - Math.exp(-dt * (calm.matches ? 4 : target > smooth ? 26 : 9)));
      uniforms.time.value += calm.matches ? 0 : dt;
      sampled += dt;
      const hist = uniforms.hist.value;
      if (sampled > 1 / 30) {
        sampled = 0;
        hist.copyWithin(1, 0, HISTORY - 1);
        hist[0] = calm.matches ? 0 : smooth * (.8 + .2 * Math.sin(uniforms.time.value * 7));
      }
      // Rests the phone once the cloth has settled. The half second lets the last change reach the screen.
      still = gsap.isTweening(pose) || lamps.some(lamp => gsap.isTweening(lamp)) || smooth > .002 || hist.some(value => value > .002) ? 0 : still + dt;
      if (still > .5) return;
      uniforms.breeze.value = pose.breeze;
      uniforms.open.value = pose.open + pose.sweep;
      uniforms.taper.value = pose.taper;
      uniforms.hem.value = pose.hem;
      uniforms.live.value = smooth;
      uniforms.touch.value[2] = pose.touch;
      spot.intensity = pose.spot;
      for (const light of feet) light.intensity = pose.foot;
      spill.intensity = 1.5 + (pose.open + pose.sweep) * 6 + smooth * 26;
      lamps.forEach((lamp, i) => {
        const glow = i < lit ? 1 : i > lit ? 0 : mode === 'recording' ? .35 + .65 * level : mode === 'ready' || mode === 'review' ? .3 : 0;
        lamp.bulb.material.color.set(glow > .3 ? '#fff3dc' : glow ? '#c98a62' : '#42503f');
        lamp.halo.material.opacity = glow;
        lamp.halo.scale.setScalar((.13 + .05 * smooth) * lamp.flare);
      });
      camera.setViewOffset(width, height, 0, pose.shift, width, height);
      renderer.render(world, camera);
    }

    // Drops resolution on slow phones, then gives up on 3D so the recording screen always stays quick.
    function guard(elapsed) {
      average += (elapsed - average) * .05;
      if (++frames < 60 || average < 24) return;
      if (ratio > 1) {
        ratio = Math.max(1, ratio - .5);
        renderer.setPixelRatio(ratio);
        frames = still = 0;
      } else if (average > 60) fallBack();
    }

    canvas.addEventListener('webglcontextlost', fallBack, { once: true });
    fit(0);
    await renderer.compileAsync(world, camera);
    requestAnimationFrame(now => { last = now; frame(now); });

    return {
      show: present,
      stop() {
        running = false;
        observer.disconnect();
        removeEventListener('resize', onResize);
        document.removeEventListener('visibilitychange', onResize);
        removeEventListener('pointerdown', onPointer);
        canvas.removeEventListener('webglcontextlost', fallBack);
        gsap.killTweensOf(pose);
        renderer.dispose();
      },
    };
  }

  return {
    show,
    setLevel(value) {
      level = value;
      if (!scene) root.style.setProperty('--open', MODES[mode].open + value * .5);
    },
  };
}

function footlights(THREE, world) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const paint = tile.getContext('2d');
  const glow = paint.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, 'rgba(255,236,200,.95)');
  glow.addColorStop(.18, 'rgba(255,196,140,.5)');
  glow.addColorStop(1, 'rgba(245,152,104,0)');
  paint.fillStyle = glow;
  paint.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(tile);
  const shape = new THREE.SphereGeometry(.017, 20, 14);
  return Array.from({ length: LAMPS }, (_, i) => {
    const fromCenter = i - (LAMPS - 1) / 2;
    const bulb = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ toneMapped: false }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false }));
    bulb.position.set(fromCenter * .094, FLOOR + .1, 2.3 - fromCenter ** 2 * .004);
    halo.position.copy(bulb.position);
    halo.position.z += .05;
    world.add(bulb, halo);
    return { bulb, halo, flare: 1 };
  });
}

// One pleated sheet, bent entirely on the graphics chip. q.x runs from the opening (0) to the wing (1), q.y from hem (-1) to top (1).
function curtain(THREE, uniforms, side, valance) {
  const material = new THREE.MeshPhysicalMaterial({
    color: valance ? '#0f2e17' : '#164a24', roughness: .95, specularIntensity: .15,
    sheen: 1, sheenColor: '#567f50', sheenRoughness: .4, side: THREE.DoubleSide,
  });
  // Without its own key each variant would silently reuse the first one's shader.
  material.customProgramCacheKey = () => `curtain${side}${valance}`;
  const gap = valance ? '0.' : 'open*mix(1.,smoothstep(.56,.74,fall),taper)+live*(.42+.42*pow(fall,1.6))';
  const ripple = valance ? '.12' : '(.1+.7*fall*fall)';
  const height = valance ? 'hem+abs(sin(k*1.9+1.57))*.045+(.5+.5*q.y)*3.' : `mix(${FLOOR}+live*(1.-q.x)*.55,3.6,.5+.5*q.y)`;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      uniform float hist[${HISTORY}], touch[3], open, live, time, taper, wing, hem, breeze;
      varying float vFall;
      float loudness(float d) {
        // A quadratic B-spline: any kink here shows up as dark specks in the velvet.
        float x = clamp(d * 8. + 1., 1., ${HISTORY - 2}.), i = floor(x + .5), f = x - i;
        return hist[int(i) - 1] * .5 * (.5 - f) * (.5 - f) + hist[int(i)] * (.75 - f * f) + hist[int(i) + 1] * .5 * (.5 + f) * (.5 + f);
      }
      vec3 drape(vec2 q) {
        float fall = .5 - .5 * q.y;
        float gap = ${gap};
        float span = max(wing - gap, .9), k = q.x * wing, x = gap + q.x * span, tight = wing / span;
        float sway = sin(time * .7 + k * 1.3) * .3 * fall * breeze;
        float phase = k * 12. + sin(k * 2.3) * 1.5 + sin(k * 5.1) * .6 + sin(q.y * 1.7 + k * 1.7) * (.3 + .8 * fall) + live * sin(q.y * 3. - time * 5.) * .7 + sway;
        float fold = sin(phase) + .25 * sin(phase * 2. + .8 + q.y * .6);
        float y = ${height};
        float z = fold * (.11 + .07 * fall) * min(tight, 1.9) + loudness(length(vec2(k, q.y * 2.4))) * (1. - q.x) * ${ripple} * exp(-k * .5);
        x += cos(phase) * .05 * tight * q.x;
        vec2 away = vec2(x * ${side}., y) - vec2(touch[0], touch[1]);
        z -= touch[2] * .5 * exp(-dot(away, away) * 5.);
        vFall = fall;
        return vec3(x * ${side}., y, z${valance ? ' * .55 + .8' : ''});
      }`)
      .replace('#include <beginnormal_vertex>', `
        vec2 Q = uv * vec2(1., 2.) - vec2(0., 1.);
        float e = .004;
        vec3 A = drape(Q + vec2(e, 0.)), B = drape(Q + vec2(0., e * 2.)), P = drape(Q);
        vec3 objectNormal = normalize(cross(A - P, B - P)) * ${side}.;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = P;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFall;')
      .replace('#include <color_fragment>', `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .17, .06), smoothstep(${valance ? '.976, .98' : '.986, .988'}, vFall));`);
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 380, valance ? 24 : 80), material);
  mesh.frustumCulled = false;
  if (side < 0) mesh.geometry.index.array.reverse();
  return mesh;
}

const BACKDROP = {
  vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `varying vec2 p;
    void main() {
      float d = length(p - vec2(0., -1.2));
      vec3 c = mix(vec3(1., .91, .76), vec3(.88, .56, .35), smoothstep(0., 1.15, d));
      c = mix(c, vec3(.36, .15, .075), smoothstep(.8, 2.1, d));
      c = mix(c, vec3(.10, .045, .028), smoothstep(1.8, 3.3, d));
      gl_FragColor = vec4(c, 1.);
    }`,
};

const BOARDS = {
  vertexShader: 'varying vec3 w; void main() { w = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }',
  fragmentShader: `uniform float live, open; varying vec3 w;
    void main() {
      float gap = max(.03, open + live * 1.5), z = clamp(w.z + .2, 0., 4.), reach = gap * (1. + z * .35), soft = .04 + z * .22;
      float light = max(1. - smoothstep(-.5, .25, w.z), (1. - smoothstep(reach - soft, reach + soft, abs(w.x))) * exp(-z * 1.05));
      float plank = smoothstep(0., .03, abs(fract(w.x * 2.2) - .5) * .9);
      vec3 dark = mix(vec3(.035, .075, .04), vec3(.051, .141, .075), smoothstep(1.2, 3.6, w.z));
      gl_FragColor = vec4(mix(dark, vec3(.72, .42, .25), light * (.55 + .45 * min(1., gap))) * (.86 + .14 * plank), 1.);
    }`,
};
