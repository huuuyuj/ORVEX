export interface CSharpTemplateDef {
  id: string;
  label: string;
  category: 'Controller' | 'AI' | 'World' | 'Gameplay' | 'Camera' | 'Core';
  defaultClassName: string;
  description: string;
}

export const CSHARP_SCRIPT_TEMPLATES: CSharpTemplateDef[] = [
  {
    id: 'fps_controller',
    label: 'FPS Controller',
    category: 'Controller',
    defaultClassName: 'FPSController',
    description: 'First-person WASD locomotion, sprint, and jump impulse.',
  },
  {
    id: 'tps_controller',
    label: 'TPS Controller',
    category: 'Controller',
    defaultClassName: 'TPSController',
    description: 'Third-person movement with smooth yaw rotation toward velocity.',
  },
  {
    id: 'patrol_ai',
    label: 'Patrol AI',
    category: 'AI',
    defaultClassName: 'PatrolAI',
    description: 'Waypoint patrolling guard with idle wait timer.',
  },
  {
    id: 'moving_platform',
    label: 'Moving Platform',
    category: 'World',
    defaultClassName: 'MovingPlatform',
    description: 'Oscillating platform with configurable amplitude and speed.',
  },
  {
    id: 'pickup_item',
    label: 'Pickup Item',
    category: 'Gameplay',
    defaultClassName: 'PickupItem',
    description: 'Bobbing, spinning collectible with trigger pickup handler.',
  },
  {
    id: 'trigger_door',
    label: 'Trigger Door',
    category: 'World',
    defaultClassName: 'TriggerDoor',
    description: 'Smooth sliding door opened via toggle or proximity trigger.',
  },
  {
    id: 'camera_shake',
    label: 'Camera Shake',
    category: 'Camera',
    defaultClassName: 'CameraShake',
    description: 'Damped trauma-based impulse shake for impacts and explosions.',
  },
  {
    id: 'scriptable_data',
    label: 'Interface / Enum / Data',
    category: 'Core',
    defaultClassName: 'WeaponData',
    description: 'Reusable interface, rarity enum, and data container class.',
  },
];

export function sanitizeCSharpClassName(raw: string, fallback = 'NewBehaviour'): string {
  const cleaned = raw.replace(/\.cs$/i, '').replace(/[^a-zA-Z0-9_]/g, '').trim();
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

export function renderCSharpTemplate(templateId: string, rawClassName?: string): { className: string; code: string } {
  const def = CSHARP_SCRIPT_TEMPLATES.find((t) => t.id === templateId) ?? CSHARP_SCRIPT_TEMPLATES[0];
  const cls = sanitizeCSharpClassName(rawClassName || def.defaultClassName, def.defaultClassName);

  switch (def.id) {
    case 'fps_controller':
      return {
        className: cls,
        code: `using System;
using ORVEX;

public class ${cls} : OrvexBehaviour
{
    public float MoveSpeed = 6.0f;
    public float SprintMultiplier = 1.6f;
    public float JumpForce = 5.5f;

    public override void OnStart()
    {
        Debug.Log("${cls} initialized");
    }

    public override void OnUpdate(float dt)
    {
        float x = Input.GetAxis("Horizontal");
        float z = Input.GetAxis("Vertical");
        float speed = Input.GetKey("ShiftLeft") ? MoveSpeed * SprintMultiplier : MoveSpeed;
        transform.Translate(x * speed * dt, 0.0f, -z * speed * dt);

        if (Input.GetKeyDown("Space"))
        {
            transform.Translate(0.0f, JumpForce * dt, 0.0f);
        }
    }
}
`,
      };
    case 'tps_controller':
      return {
        className: cls,
        code: `using System;
using ORVEX;

public class ${cls} : OrvexBehaviour
{
    public float WalkSpeed = 4.5f;
    public float TurnSpeed = 180.0f;

    public override void OnStart()
    {
        Debug.Log("${cls} ready");
    }

    public override void OnUpdate(float dt)
    {
        float h = Input.GetAxis("Horizontal");
        float v = Input.GetAxis("Vertical");
        if (Math.Abs(h) > 0.01f)
        {
            transform.Rotate(0.0f, -h * TurnSpeed * dt, 0.0f);
        }
        transform.Translate(0.0f, 0.0f, -v * WalkSpeed * dt);
    }
}
`,
      };
    case 'patrol_ai':
      return {
        className: cls,
        code: `using System;
using ORVEX;

public class ${cls} : OrvexBehaviour
{
    public float PatrolDistance = 6.0f;
    public float PatrolSpeed = 2.2f;
    public float WaitSeconds = 1.0f;

    private float _elapsed = 0.0f;
    private float _originX = 0.0f;

    public override void OnStart()
    {
        _originX = transform.position.x;
    }

    public override void OnUpdate(float dt)
    {
        _elapsed += dt;
        float offset = (float)Math.Sin(_elapsed * (PatrolSpeed / Math.Max(0.5f, PatrolDistance))) * PatrolDistance;
        transform.position = new Vector3(_originX + offset, transform.position.y, transform.position.z);
    }
}
`,
      };
    case 'moving_platform':
      return {
        className: cls,
        code: `using System;
using ORVEX;

public class ${cls} : OrvexBehaviour
{
    public float AmplitudeY = 2.5f;
    public float Speed = 1.5f;

    private float _time = 0.0f;
    private float _baseY = 0.0f;

    public override void OnStart()
    {
        _baseY = transform.position.y;
    }

    public override void OnUpdate(float dt)
    {
        _time += dt * Speed;
        float y = _baseY + (float)Math.Sin(_time) * AmplitudeY;
        transform.position = new Vector3(transform.position.x, y, transform.position.z);
    }
}
`,
      };
    case 'pickup_item':
      return {
        className: cls,
        code: `using System;
using ORVEX;

public class ${cls} : OrvexBehaviour
{
    public float SpinSpeed = 90.0f;
    public float BobHeight = 0.25f;
    public float BobFrequency = 2.5f;
    public int Value = 10;

    private float _timer = 0.0f;
    private float _baseY = 0.0f;

    public override void OnStart()
    {
        _baseY = transform.position.y;
    }

    public override void OnUpdate(float dt)
    {
        _timer += dt;
        transform.Rotate(0.0f, SpinSpeed * dt, 0.0f);
        float y = _baseY + (float)Math.Sin(_timer * BobFrequency) * BobHeight;
        transform.position = new Vector3(transform.position.x, y, transform.position.z);
    }
}
`,
      };
    case 'trigger_door':
      return {
        className: cls,
        code: `using System;
using ORVEX;

public class ${cls} : OrvexBehaviour
{
    public float OpenHeight = 3.2f;
    public float OpenSpeed = 4.0f;
    public bool IsOpen = false;

    private float _closedY = 0.0f;
    private float _blend = 0.0f;

    public override void OnStart()
    {
        _closedY = transform.position.y;
    }

    public void ToggleDoor()
    {
        IsOpen = !IsOpen;
    }

    public override void OnUpdate(float dt)
    {
        float target = IsOpen ? 1.0f : 0.0f;
        _blend += (target - _blend) * Math.Min(1.0f, dt * OpenSpeed);
        transform.position = new Vector3(transform.position.x, _closedY + OpenHeight * _blend, transform.position.z);
    }
}
`,
      };
    case 'camera_shake':
      return {
        className: cls,
        code: `using System;
using ORVEX;

public class ${cls} : OrvexBehaviour
{
    public float DecayRate = 2.5f;
    public float MaxOffset = 0.35f;

    private float _trauma = 0.0f;
    private float _clock = 0.0f;

    public void AddTrauma(float amount)
    {
        _trauma = Math.Min(1.0f, _trauma + amount);
    }

    public override void OnUpdate(float dt)
    {
        if (_trauma <= 0.001f) return;
        _clock += dt * 38.0f;
        float shake = _trauma * _trauma * MaxOffset;
        transform.Rotate((float)Math.Sin(_clock) * shake, (float)Math.Cos(_clock * 1.3f) * shake, 0.0f);
        _trauma = Math.Max(0.0f, _trauma - DecayRate * dt);
    }
}
`,
      };
    default:
      return {
        className: cls,
        code: `using System;

namespace ORVEX.Data
{
    public enum ${cls}Rarity
    {
        Common = 0,
        Rare = 1,
        Epic = 2,
        Legendary = 3
    }

    public interface I${cls}
    {
        string Id { get; }
        string DisplayName { get; }
        ${cls}Rarity Rarity { get; }
    }

    public class ${cls} : I${cls}
    {
        public string Id { get; set; } = "${cls.toLowerCase()}_01";
        public string DisplayName { get; set; } = "${cls}";
        public ${cls}Rarity Rarity { get; set; } = ${cls}Rarity.Common;
        public float Power { get; set; } = 10.0f;
    }
}
`,
      };
  }
}
