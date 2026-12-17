"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { initGsap } from "@/lib/gsap"; // ensures gsap ticker plugins registered (kept for consistency)

/**
 * Hero 3D scene — holographic low-poly battle tank on a neon grid,
 * with drifting ember/spark particles, mouse parallax and turret tracking.
 * Pure Three.js, self-contained, disposes cleanly on unmount.
 */
export default function ThreeScene() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    initGsap();
    const mount = mountRef.current;
    if (!mount) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isMobile = window.matchMedia("(max-width: 768px)").matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      // async so React doesn't cascade-render inside the effect body
      const id = window.setTimeout(() => setFailed(true), 0);
      return () => window.clearTimeout(id);
    }

    const width = mount.clientWidth || 1;
    const height = mount.clientHeight || 1;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0a0b0f, 0.055);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0, 1.7, 8);

    /* ----------------------------- Lights ----------------------------- */
    scene.add(new THREE.AmbientLight(0x8899bb, 0.5));
    const key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(5, 8, 5);
    scene.add(key);
    const cyanLight = new THREE.PointLight(0x3fe3ff, 30, 30);
    cyanLight.position.set(-7, 2.5, 3);
    scene.add(cyanLight);
    const amberLight = new THREE.PointLight(0xffb21e, 26, 30);
    amberLight.position.set(7, 3, -2);
    scene.add(amberLight);
    // muzzle flicker light
    const muzzle = new THREE.PointLight(0xffb21e, 0, 8);
    muzzle.position.set(2.6, 0.75, 0);
    scene.add(muzzle);

    /* ------------------------- Tank construction ----------------------- */
    const tank = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1c2b33,
      metalness: 0.85,
      roughness: 0.35,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x121820,
      metalness: 0.9,
      roughness: 0.45,
    });
    const amberMat = new THREE.MeshStandardMaterial({
      color: 0x1a1408,
      emissive: 0xffb21e,
      emissiveIntensity: 0.9,
      metalness: 0.4,
      roughness: 0.5,
    });
    const cyanMat = new THREE.MeshStandardMaterial({
      color: 0x081418,
      emissive: 0x3fe3ff,
      emissiveIntensity: 1.0,
      metalness: 0.4,
      roughness: 0.5,
    });
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x3fe3ff,
      transparent: true,
      opacity: 0.55,
    });
    const amberEdgeMat = new THREE.LineBasicMaterial({
      color: 0xffb21e,
      transparent: true,
      opacity: 0.7,
    });

    const addBox = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      edge?: THREE.LineBasicMaterial
    ) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      tank.add(mesh);
      if (edge) {
        const line = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edge);
        line.position.copy(mesh.position);
        tank.add(line);
      }
      return mesh;
    };

    // hull (lower body) + sloped glacis
    addBox(3.4, 0.55, 1.7, 0, 0.55, 0, bodyMat, edgeMat);
    const glacis = addBox(1.1, 0.5, 1.7, -1.95, 0.42, 0, bodyMat, edgeMat);
    glacis.rotation.z = -0.28;
    // side skirts / tracks
    addBox(3.7, 0.5, 0.42, 0, 0.28, 0.95, darkMat, edgeMat);
    addBox(3.7, 0.5, 0.42, 0, 0.28, -0.95, darkMat, edgeMat);
    // wheels hint
    addBox(3.2, 0.34, 0.3, 0, 0.2, 1.02, darkMat);
    addBox(3.2, 0.34, 0.3, 0, 0.2, -1.02, darkMat);
    // rear rack
    addBox(0.5, 0.4, 1.3, 1.85, 0.75, 0, darkMat, edgeMat);

    // turret group (so it can yaw independently)
    const turret = new THREE.Group();
    const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.3, 8), darkMat);
    turretBase.position.y = 0.9;
    turret.add(turretBase);
    const turretBodyGeo = new THREE.BoxGeometry(1.35, 0.42, 1.1);
    const turretBody = new THREE.Mesh(turretBodyGeo, bodyMat);
    turretBody.position.y = 1.18;
    turret.add(turretBody);
    const turretEdge = new THREE.LineSegments(new THREE.EdgesGeometry(turretBodyGeo), amberEdgeMat);
    turretEdge.position.y = 1.18;
    turret.add(turretEdge);
    // commander hatch
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12), darkMat);
    hatch.position.set(-0.25, 1.44, -0.15);
    turret.add(hatch);
    // antenna
    const antennaGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.9, 4);
    const antenna = new THREE.Mesh(antennaGeo, darkMat);
    antenna.position.set(-0.55, 1.85, -0.3);
    antenna.rotation.z = 0.18;
    turret.add(antenna);
    // barrel
    const barrelGeo = new THREE.CylinderGeometry(0.075, 0.09, 2.3, 10);
    const barrel = new THREE.Mesh(barrelGeo, darkMat);
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(1.6, 1.2, 0);
    turret.add(barrel);
    const muzzleTipGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.22, 10);
    const muzzleTip = new THREE.Mesh(muzzleTipGeo, amberMat);
    muzzleTip.rotation.z = Math.PI / 2;
    muzzleTip.position.set(2.72, 1.2, 0);
    turret.add(muzzleTip);
    // coax glow strip
    const stripGeo = new THREE.BoxGeometry(0.5, 0.06, 1.14);
    const strip = new THREE.Mesh(stripGeo, cyanMat);
    strip.position.set(0.1, 1.42, 0);
    turret.add(strip);
    tank.add(turret);

    // hull glow stripes
    const hullStripGeo = new THREE.BoxGeometry(1.4, 0.06, 1.74);
    const hullStrip = new THREE.Mesh(hullStripGeo, amberMat);
    hullStrip.position.set(-0.6, 0.62, 0);
    tank.add(hullStrip);

    tank.position.y = -0.9;
    tank.rotation.y = 0.6;
    scene.add(tank);

    /* ------------------------------ Grid floor ------------------------- */
    const grid = new THREE.GridHelper(60, 60, 0x1c3348, 0x0e1a26);
    grid.position.y = -1.35;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.5;
    scene.add(grid);

    const gridAmber = new THREE.GridHelper(60, 12, 0x33230a, 0x241a0c);
    gridAmber.position.y = -1.34;
    (gridAmber.material as THREE.Material).transparent = true;
    (gridAmber.material as THREE.Material).opacity = 0.35;
    scene.add(gridAmber);

    /* ------------------------------ Particles -------------------------- */
    const makeParticles = (count: number, color: number, size: number, opacity: number) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 26;
        pos[i * 3 + 1] = Math.random() * 9;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 14;
      }
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.PointsMaterial({
        color,
        size,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      return new THREE.Points(geo, mat);
    };
    const sparksCyan = makeParticles(isMobile ? 120 : 260, 0x3fe3ff, 0.055, 0.85);
    const sparksAmber = makeParticles(isMobile ? 90 : 200, 0xffb21e, 0.07, 0.8);
    scene.add(sparksCyan, sparksAmber);

    /* ------------------------------ Interaction ------------------------ */
    const mouse = { x: 0, y: 0 };
    const onMouse = (e: MouseEvent) => {
      mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("mousemove", onMouse, { passive: true });

    const onResize = () => {
      if (!mount) return;
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    /* ------------------------------ Loop ------------------------------- */
    let raf = 0;
    let last = performance.now();
    let elapsed = 0;
    let turretYaw = 0;

    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) return;
      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      elapsed += dt;

      // tank idle motion
      tank.rotation.y += dt * 0.18;
      tank.position.y = -0.9 + Math.sin(elapsed * 0.9) * 0.09;
      tank.rotation.z = Math.sin(elapsed * 0.6) * 0.012;

      // turret tracks the cursor slightly
      const targetYaw = mouse.x * 0.55;
      turretYaw += (targetYaw - turretYaw) * 0.06;
      turret.rotation.y = turretYaw;
      barrel.rotation.y = 0; // barrel is child of turret; keep aligned

      // camera parallax
      camera.position.x += (mouse.x * 0.9 - camera.position.x) * 0.03;
      camera.position.y += (1.7 - mouse.y * 0.35 - camera.position.y) * 0.03;
      camera.lookAt(0, 0.15, 0);

      // particles drift upward with wrap
      [sparksCyan, sparksAmber].forEach((pts) => {
        const attr = pts.geometry.getAttribute("position") as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        for (let i = 1; i < arr.length; i += 3) {
          arr[i] += dt * 0.35;
          if (arr[i] > 9) arr[i] = 0;
        }
        attr.needsUpdate = true;
      });
      sparksCyan.rotation.y = elapsed * 0.02;
      sparksAmber.rotation.y = -elapsed * 0.015;

      // occasional muzzle flicker
      const pulse = Math.max(0, Math.sin(elapsed * 2.2) - 0.985) * 60;
      muzzle.intensity = pulse;

      grid.position.z = (elapsed * 0.6) % 1; // subtle conveyor illusion
      renderer.render(scene, camera);
    };

    if (reduced) {
      renderer.render(scene, camera); // single static frame
    } else {
      tick();
    }

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("mousemove", onMouse);
      window.removeEventListener("resize", onResize);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.LineSegments) {
          obj.geometry.dispose();
          const m = obj.material;
          if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
          else m.dispose();
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (failed) {
    // CSS-only fallback backdrop if WebGL is unavailable
    return (
      <div className="absolute inset-0 bg-blueprint" aria-hidden="true">
        <div className="absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber/10 blur-3xl" />
      </div>
    );
  }

  return <div ref={mountRef} className="absolute inset-0" aria-hidden="true" />;
}
