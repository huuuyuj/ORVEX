using ORVEX;

public class Directional_Light_Idle_AnimationTrack : OrvexBehaviour
{
    [SerializeField]
    public float PlaybackSpeed = 1.0f;

    [SerializeField]
    public float Duration = 0.05f;

    private float elapsed = 0.0f;

    public override void OnStart()
    {
        elapsed = 0.0f;
        Debug.Log("Directional_Light_Idle_AnimationTrack animation started (1 keyframes).");
    }

    public override void OnUpdate(float dt)
    {
        elapsed += dt * PlaybackSpeed;
        float t = Mathf.Repeat(elapsed, Duration);
        Transform.SetPosition(4.0f, 8.0f, 4.0f);
        Transform.SetRotation(-48.0f, 35.0f, 0.0f);
        Transform.SetScale(1.0f, 1.0f, 1.0f);
    }
}
