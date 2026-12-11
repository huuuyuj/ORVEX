using ORVEX;

public class BuoyantCrate : OrvexBehaviour
{
    public float ImpulseBoost = 1.4f;

    public override void OnStart()
    {
        Debug.Log("BuoyantCrate spawned on dynamic ocean wave field.");
    }

    public override void OnUpdate(float dt)
    {
        float sway = Mathf.Sin(Time.ElapsedTime * 1.6f) * 14.0f * dt;
        Transform.Rotate(0.0f, sway, 0.0f);
    }

    public override void OnCollisionEnter(string otherName)
    {
        Rigidbody.AddForce(0.0f, ImpulseBoost, 0.0f);
        Debug.Log("BuoyantCrate impact rebound from " + otherName);
    }
}
