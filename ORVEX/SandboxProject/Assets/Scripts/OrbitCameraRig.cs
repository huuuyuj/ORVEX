using ORVEX;

public class OrbitCameraRig : OrvexBehaviour
{
    public float OrbitRadius = 3.2f;
    public float BobAmplitude = 0.35f;

    public override void OnStart()
    {
        Debug.Log("OrbitCameraRig active.");
    }

    public override void OnUpdate(float dt)
    {
        float t = Time.ElapsedTime * 0.85f;
        float bob = Mathf.Sin(t * 2.0f) * BobAmplitude * dt;
        Transform.Translate(0.0f, bob, 0.0f);
        Transform.Rotate(0.0f, 18.0f * dt, 0.0f);
    }
}
